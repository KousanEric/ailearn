// One AI in training: its brain, its log and its files. Knows nothing about the other AIs.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { type AttemptResult, REWARD_PARTS } from '../src/sim/chairAttempt.ts';
import { neutralNorm } from '../src/sim/policy.ts';
import { worldHash } from '../src/train/config.ts';
import { type EsState, TEST_SEEDS, examSeeds, newState, trainingSeed } from '../src/train/es.ts';
import type { Job, JobResult } from '../src/train/rollouts.ts';
import { type Memory, type Strategy, learn, randomBrain } from '../src/train/strategies.ts';

export type RunJobs = (jobs: Omit<Job, 'id'>[]) => Promise<JobResult[]>;
const TEST_EVERY = 10;
/** Test attempts whose movements are kept, so the rooms page can show them. */
const KEEP_MOVEMENTS = 4;

const b64 = (a: Float32Array | Float64Array): string => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const f32 = (t: string): Float32Array => new Float32Array(Uint8Array.from(Buffer.from(t, 'base64')).buffer);
const f64 = (t: string): Float64Array => new Float64Array(Uint8Array.from(Buffer.from(t, 'base64')).buffer);
const chunk = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
export const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? (s[h] as number) : ((s[h - 1] as number) + (s[h] as number)) / 2;
};

export class Trainee {
  readonly name: string;
  readonly strategy: Strategy;
  readonly seed: number;
  finished = false;
  simSteps = 0;
  private readonly dir: string;
  private readonly budget: number;
  private state: EsState;
  private memory: Memory = {};
  private attempts = 0;
  private exams = 0;
  private goodTests = 0;
  private best = 0;
  private testedAt = -1;

  constructor(root: string, strategy: Strategy, seed: number, budget: number) {
    this.strategy = strategy;
    this.seed = seed;
    this.budget = budget;
    this.name = `${strategy.id}-s${seed}`;
    this.dir = `${root}/${this.name}`;
    mkdirSync(this.dir, { recursive: true });
    const { es, weights } = strategy;
    const config = JSON.stringify({ runSeed: seed, world: worldHash(), strategy: strategy.id, es, weights, testEvery: TEST_EVERY, budget }, null, 2);
    this.state = newState(seed);
    if (!strategy.learns) this.state.norm = neutralNorm();
    if (existsSync(`${this.dir}/latest.json`)) {
      if (readFileSync(`${this.dir}/config.json`, 'utf8') !== config) throw new Error(`${this.name} was trained with other settings`);
      this.resume();
    } else {
      writeFileSync(`${this.dir}/config.json`, config);
      writeFileSync(`${this.dir}/log.jsonl`, '');
    }
  }

  get generation(): number {
    return this.state.generation;
  }

  /** A test is waiting. Also true right after a restart, so every room soon has something to show. */
  get testDue(): boolean {
    return this.state.generation % TEST_EVERY === 0 && this.testedAt !== this.state.generation;
  }

  private log(row: object): void {
    appendFileSync(`${this.dir}/log.jsonl`, `${JSON.stringify(row)}\n`);
  }
  private write(file: string, body: object): void {
    writeFileSync(`${this.dir}/${file}.tmp`, JSON.stringify(body));
    renameSync(`${this.dir}/${file}.tmp`, `${this.dir}/${file}`); // never leaves a half-written file
  }

  /** The complete training state, written before each test, so the test is simply repeated after a restart. */
  private saveLatest(): void {
    const { state: s } = this;
    this.write('latest.json', {
      generation: s.generation,
      params: b64(s.params),
      adamM: b64(s.adamM),
      adamV: b64(s.adamV),
      obsStats: b64(s.obsStats),
      mean: b64(s.norm.mean),
      scale: b64(s.norm.scale),
      memory: this.memory,
      counters: { attempts: this.attempts, simSteps: this.simSteps, exams: this.exams, goodTests: this.goodTests, best: this.best },
    });
  }

  private resume(): void {
    const s = JSON.parse(readFileSync(`${this.dir}/latest.json`, 'utf8'));
    this.state = {
      generation: s.generation,
      params: f32(s.params),
      adamM: f32(s.adamM),
      adamV: f32(s.adamV),
      obsStats: f64(s.obsStats),
      norm: { mean: f32(s.mean), scale: f32(s.scale) },
    };
    this.memory = s.memory ?? {};
    ({ attempts: this.attempts, simSteps: this.simSteps, exams: this.exams, goodTests: this.goodTests, best: this.best } = s.counters);
    const rows = readFileSync(`${this.dir}/log.jsonl`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    this.finished = rows.some((r) => r.type === 'end');
    if (this.finished) return;
    // Drop log lines from after the saved moment: that work is done again.
    const keep = rows.filter((r) => (r.type === 'generation' ? r.generation <= s.generation : r.generation < s.generation));
    writeFileSync(`${this.dir}/log.jsonl`, keep.map((r) => `${JSON.stringify(r)}\n`).join(''));
  }

  private async test(run: RunJobs, seeds: readonly number[], record: number): Promise<AttemptResult[]> {
    const { params, norm } = this.state;
    const jobs = chunk(seeds, 4).map((part, i) => ({
      level: 1 as const,
      weights: this.strategy.weights,
      free: false,
      params,
      norm,
      record: i * 4 < record,
      kind: { test: { seeds: part } },
    }));
    return (await run(jobs)).flatMap((r) => r.results);
  }

  /** One test if it is due, otherwise one generation. Returns a line worth printing, if any. */
  async advance(run: RunJobs): Promise<string | null> {
    const g = this.state.generation;
    if (this.testDue) return this.testNow(run, g);
    const { strategy, seed: runSeed } = this;
    const seed = trainingSeed(runSeed, g);
    const samples = Array.from({ length: 2 * strategy.es.pairs }, (_, i) => i);
    const common = { level: 1 as const, weights: strategy.weights, free: false, norm: this.state.norm };
    const sigma = strategy.sigma(g);
    const jobs = strategy.learns
      ? chunk(samples, 4).map((s) => ({ ...common, params: this.state.params, kind: { train: { sigma, runSeed, generation: g, seed, samples: s } } }))
      : samples.map((i) => ({ ...common, params: randomBrain(runSeed, g, i), kind: { train: { sigma: 0, runSeed, generation: g, seed, samples: [0] } } }));
    const t0 = performance.now();
    const done = await run(jobs);
    const results = done.flatMap((r) => r.results);
    const steps = results.reduce((a, r) => a + r.physicsSteps, 0);
    this.attempts += results.length;
    this.simSteps += steps;
    const scores = results.map((r) => r.score);
    this.log({
      type: 'generation',
      generation: g + 1,
      attempts: this.attempts,
      simSteps: this.simSteps,
      mean: mean(scores),
      max: Math.max(...scores),
      parts: Object.fromEntries(REWARD_PARTS.map((n) => [n, +mean(results.map((r) => r.parts[n])).toFixed(4)])),
      bestSeconds: Math.max(...results.map((r) => r.seconds)),
      stepsPerSecond: Math.round(steps / ((performance.now() - t0) / 1000)),
    });
    ({ state: this.state, memory: this.memory } = learn(strategy, this.state, this.memory, runSeed, results, done.flatMap((r) => r.obsStats)));
    return null;
  }

  private async testNow(run: RunJobs, g: number): Promise<string> {
    this.saveLatest();
    const results = await this.test(run, TEST_SEEDS, KEEP_MOVEMENTS);
    const seconds = results.map((r) => r.seconds);
    const passed = results.filter((r) => r.success).length;
    const failed: Record<string, number> = {};
    for (const r of results) if (r.failed) failed[r.failed] = (failed[r.failed] ?? 0) + 1;
    this.best = Math.max(this.best, ...seconds);
    this.write(`gen-${g}.json`, { runSeed: this.seed, generation: g, attempts: this.attempts, simSteps: this.simSteps, params: b64(this.state.params), mean: b64(this.state.norm.mean), scale: b64(this.state.norm.scale) });
    this.write('view.json', {
      generation: g,
      passed,
      of: results.length,
      attempts: results.slice(0, KEEP_MOVEMENTS).map((r) => ({ seed: r.seed, success: r.success, seconds: r.seconds, failed: r.failed, duration: r.duration, frames: b64(flatten(r.frames)) })),
    });
    this.log({ type: 'test', generation: g, passed, of: results.length, median: median(seconds), best: this.best, seconds: seconds.map((x) => +x.toFixed(3)), failed, feetLoad: mean(results.map((r) => r.feetLoad)), attempts: this.attempts, simHours: (this.simSteps * 0.004) / 3600 });
    this.goodTests = passed >= 16 ? this.goodTests + 1 : 0;
    this.testedAt = g;
    let note = `${this.name} gen ${g}: ${passed}/20, median ${median(seconds).toFixed(1)} s, ${((this.simSteps * 0.004) / 3600).toFixed(1)} h`;
    let learned = false;
    if (this.goodTests >= 2) {
      const exam = await this.test(run, examSeeds(this.exams++), 0);
      const ok = exam.filter((r) => r.success).length;
      this.log({ type: 'exam', generation: g, passed: ok, of: exam.length, median: median(exam.map((r) => r.seconds)) });
      note += `, EXAM ${ok}/100`;
      learned = ok >= 80;
      this.goodTests = 0;
    }
    if (learned || this.simSteps >= this.budget) {
      this.finished = true;
      this.log({ type: 'end', learnedAt: learned ? g : null, generation: g, simHours: (this.simSteps * 0.004) / 3600 });
      note += learned ? ', LEARNED' : ', practice time used up';
    }
    return note;
  }
}

function flatten(frames: readonly Float32Array[]): Float32Array {
  const n = frames[0]?.length ?? 0;
  const out = new Float32Array(n * frames.length);
  frames.forEach((f, i) => out.set(f, i * n));
  return out;
}
