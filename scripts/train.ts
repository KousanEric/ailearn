// Trains level 1 outside the browser, with exactly the same simulation and algorithm code.
//   node scripts/train.ts --name pilot --seed 1 --generations 300 --threads 2
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { REWARD_PARTS } from '../src/sim/chairAttempt.ts';
import { LEVEL1 } from '../src/train/config.ts';
import { TEST_SEEDS, examSeeds, newState, trainingSeed, update } from '../src/train/es.ts';
import type { Job, JobResult } from '../src/train/rollouts.ts';

const { values: arg } = parseArgs({
  options: {
    name: { type: 'string', default: 'run' },
    seed: { type: 'string', default: '1' },
    generations: { type: 'string', default: '300' },
    threads: { type: 'string', default: '2' },
    sigma: { type: 'string' },
    lr: { type: 'string' },
    ranking: { type: 'string' },
  },
});
const runSeed = Number(arg.seed);
const cfg = structuredClone(LEVEL1);
if (arg.sigma) cfg.es.sigma = Number(arg.sigma);
if (arg.lr) cfg.es.learningRate = Number(arg.lr);
if (arg.ranking === 'centered' || arg.ranking === 'top-half') cfg.es.ranking = arg.ranking;

const dir = `runs/${arg.name}-s${runSeed}`;
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/config.json`, JSON.stringify({ runSeed, ...cfg }, null, 2));
writeFileSync(`${dir}/log.jsonl`, '');
const log = (row: object): void => appendFileSync(`${dir}/log.jsonl`, `${JSON.stringify(row)}\n`);

const threads = Array.from({ length: Number(arg.threads) }, () => new Worker(new URL('./train-thread.ts', import.meta.url)));
await Promise.all(threads.map((w) => new Promise((done, fail) => w.once('message', done).once('error', fail))));
let nextId = 0;
/** Hand out jobs one at a time, so a fast thread never waits for a slow one. Results keep the job order. */
async function runAll(jobs: Omit<Job, 'id'>[]): Promise<JobResult[]> {
  const out = new Array<JobResult>(jobs.length);
  let next = 0;
  await Promise.all(
    threads.map(async (w) => {
      while (next < jobs.length) {
        const i = next++;
        const job = { ...jobs[i], id: nextId++ } as Job;
        out[i] = await new Promise<JobResult>((done, fail) => {
          w.once('message', (r: JobResult) => {
            w.off('error', fail);
            done(r);
          });
          w.once('error', fail);
          w.postMessage(job);
        });
      }
    }),
  );
  return out;
}
const chunk = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? (s[h] as number) : ((s[h - 1] as number) + (s[h] as number)) / 2;
};

let state = newState(runSeed);
let attempts = 0;
let simSteps = 0;
let exams = 0;
let goodTests = 0;
let learnedAt: number | null = null;
let best = 0;
const started = performance.now();
const common = { level: 1 as const, weights: cfg.weights, free: false };

async function test(seeds: readonly number[]): Promise<{ passed: number; seconds: number[]; failed: Record<string, number>; load: number }> {
  const jobs = chunk(seeds, 5).map((s) => ({ ...common, params: state.params, norm: state.norm, kind: { test: { seeds: s } } }));
  const all = (await runAll(jobs)).flatMap((r) => r.results);
  const failed: Record<string, number> = {};
  for (const r of all) if (r.failed) failed[r.failed] = (failed[r.failed] ?? 0) + 1;
  return { passed: all.filter((r) => r.success).length, seconds: all.map((r) => r.seconds), failed, load: mean(all.map((r) => r.feetLoad)) };
}

const save = (name: string): void => {
  writeFileSync(
    `${dir}/${name}.json`,
    JSON.stringify({
      runSeed,
      generation: state.generation,
      attempts,
      simSteps,
      params: Buffer.from(state.params.buffer).toString('base64'),
      mean: Buffer.from(state.norm.mean.buffer).toString('base64'),
      scale: Buffer.from(state.norm.scale.buffer).toString('base64'),
    }),
  );
};

for (;;) {
  const g = state.generation;
  if (g % cfg.testEvery === 0) {
    const t = await test(TEST_SEEDS);
    best = Math.max(best, ...t.seconds);
    const minutes = (performance.now() - started) / 60000;
    log({ type: 'test', generation: g, passed: t.passed, of: 20, median: median(t.seconds), best, failed: t.failed, feetLoad: t.load, attempts, simHours: (simSteps * 0.004) / 3600, minutes });
    console.log(`gen ${g}: ${t.passed}/20, median ${median(t.seconds).toFixed(1)} s, best ${best.toFixed(1)} s, ${JSON.stringify(t.failed)}, feet carry ${(t.load * 100).toFixed(0)}%, ${minutes.toFixed(1)} min`);
    save(`gen-${g}`);
    goodTests = t.passed >= 16 ? goodTests + 1 : 0;
    if (learnedAt === null && goodTests >= 2) {
      const e = await test(examSeeds(exams++));
      log({ type: 'exam', generation: g, passed: e.passed, of: 100, median: median(e.seconds), failed: e.failed });
      console.log(`gen ${g}: EXAM on 100 new seeds: ${e.passed}/100`);
      if (e.passed >= 80) learnedAt = g;
      goodTests = 0;
    }
  }
  if (g >= Number(arg.generations) || (learnedAt !== null && g >= learnedAt + 30)) break;
  const seed = trainingSeed(runSeed, g);
  const samples = Array.from({ length: 2 * cfg.es.pairs }, (_, i) => i);
  const t0 = performance.now();
  const done = await runAll(
    chunk(samples, 4).map((s) => ({
      ...common,
      params: state.params,
      norm: state.norm,
      kind: { train: { sigma: cfg.es.sigma, runSeed, generation: g, seed, samples: s } },
    })),
  );
  const results = done.flatMap((r) => r.results);
  const steps = results.reduce((a, r) => a + r.physicsSteps, 0);
  attempts += results.length;
  simSteps += steps;
  const parts = Object.fromEntries(REWARD_PARTS.map((n) => [n, +mean(results.map((r) => r.parts[n])).toFixed(4)]));
  const scores = results.map((r) => r.score);
  log({ type: 'generation', generation: g + 1, attempts, simSteps, mean: mean(scores), max: Math.max(...scores), parts, bestSeconds: Math.max(...results.map((r) => r.seconds)), stepsPerSecond: Math.round(steps / ((performance.now() - t0) / 1000)) });
  state = update(state, cfg.es, runSeed, scores, done.flatMap((r) => r.obsStats));
}
save('final');
log({ type: 'end', learnedAt, generation: state.generation, minutes: (performance.now() - started) / 60000 });
console.log(learnedAt === null ? 'NOT LEARNED' : `LEARNED at generation ${learnedAt}`);
for (const w of threads) await w.terminate();
