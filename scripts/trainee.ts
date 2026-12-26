// One AI of the Node trainer: a Learner whose log, brains and complete state are kept in files.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { ALGORITHMS, type AlgorithmId } from '../src/train/algorithms/index.ts';
import type { EventId } from '../src/sim/events.ts';
import { type LevelId, levelAt } from '../src/sim/judge.ts';
import { TASKS, worldHash } from '../src/train/config.ts';
import { encodeFloats, storeExplore } from '../src/train/exported.ts';
import { type GenerationRow, Learner, type RunJobs, type Snapshot, TEST_EVERY, graduated, simHours } from '../src/train/learner.ts';

/** Test attempts whose movements are kept, so the rooms page can show them. */
const KEEP_MOVEMENTS = 4;
/** Save this often between tests too, so a crash of the computer costs minutes, not hours. */
export const SAVE_EVERY = 5 * 60 * 1000;

/** Never leaves a half-written file. */
export function replaceFile(path: string, body: string | Uint8Array): void {
  writeFileSync(`${path}.tmp`, body);
  renameSync(`${path}.tmp`, path);
}
/** Seconds this thread has really worked. */
export const busySeconds = (): number => {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1e6;
};

export interface AiSpec {
  root: string;
  event: EventId;
  algorithm: AlgorithmId;
  seed: number;
  /** Physics steps it may practise at this level. */
  budget: number;
  level: LevelId;
  /** It has learned this level, the last one, and now fights against its own past. */
  duel?: boolean;
}
export const aiName = (s: AiSpec): string => `${s.algorithm}-s${s.seed}${s.level > 1 ? `-level${s.level}` : ''}`;

export class Trainee {
  readonly name: string;
  readonly learner: Learner;
  private readonly dir: string;
  learned = false;
  private thinking = 0; // seconds of processor time for practising and learning, tests and forced rests not included

  constructor(spec: AiSpec) {
    const { event, algorithm, seed, budget, level } = spec;
    const task = levelAt(TASKS[event], level);
    this.name = aiName(spec);
    this.dir = `${spec.root}/${this.name}`;
    mkdirSync(this.dir, { recursive: true });
    const config = JSON.stringify({ event, runSeed: seed, level, world: worldHash(event, level), strategy: algorithm, weights: task.weights, testEvery: TEST_EVERY, budget }, null, 2);
    if (!existsSync(`${this.dir}/state.bin`)) {
      writeFileSync(`${this.dir}/config.json`, config);
      writeFileSync(`${this.dir}/log.jsonl`, '');
      if (level === 1) this.learner = new Learner(ALGORITHMS[algorithm], seed, budget, undefined, task);
      else {
        // It goes on with everything it had when it learned the level below.
        const below = deserialize(readFileSync(`${spec.root}/${aiName({ ...spec, level: (level - 1) as LevelId })}/state.bin`)) as Snapshot;
        this.learner = new Learner(ALGORITHMS[algorithm], seed, budget, graduated(ALGORITHMS[algorithm], below.mind, !!(task.ramp || task.known)), task);
      }
      return;
    }
    if (readFileSync(`${this.dir}/config.json`, 'utf8') !== config) throw new Error(`${this.name} was trained with other settings`);
    const saved = deserialize(readFileSync(`${this.dir}/state.bin`)) as Snapshot & { thinking: number };
    this.thinking = saved.thinking;
    this.learner = new Learner(ALGORITHMS[algorithm], seed, budget, { mind: saved.mind, counters: saved.counters }, task);
    // Drop log lines from after the saved moment: that work is done again.
    const g = saved.mind.round;
    const rows = readFileSync(`${this.dir}/log.jsonl`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    const keep = rows.filter((r) => r.generation <= g);
    this.learner.finished = keep.some((r) => r.type === 'end');
    this.learned = keep.some((r) => r.type === 'end' && r.learnedAt !== null);
    if (keep.length < rows.length) writeFileSync(`${this.dir}/log.jsonl`, keep.map((r) => `${JSON.stringify(r)}\n`).join(''));
  }

  private write(file: string, body: string | Uint8Array): void {
    replaceFile(`${this.dir}/${file}`, body);
  }

  /** Practise until the next test is due, take the test, save everything. Returns a line worth printing. */
  async untilTested(run: RunJobs, busy = busySeconds): Promise<string> {
    const { learner } = this;
    let last: GenerationRow | null = null;
    let told = 0;
    let t0 = busy();
    let saved = performance.now();
    while (!learner.testDue) {
      last = (await learner.advance(run)).rows[0] as GenerationRow;
      if (performance.now() - told > 4000) {
        this.write('now.json', JSON.stringify(last)); // lets the page show that it is working
        told = performance.now();
      }
      if (performance.now() - saved > SAVE_EVERY) {
        saved = performance.now();
        const t = busy();
        this.thinking += t - t0;
        t0 = t;
        this.save();
      }
    }
    this.thinking += busy() - t0;
    const { rows, tests } = await learner.advance(run, KEEP_MOVEMENTS);
    const { mind, counters } = learner.snapshot;
    const g = mind.round;
    const vary = learner.algorithm.vary?.(mind);
    this.write(
      `gen-${g}.json`,
      JSON.stringify({ runSeed: learner.seed, generation: g, attempts: counters.attempts, simSteps: counters.simSteps, params: encodeFloats(mind.params), mean: encodeFloats(mind.norm.mean), scale: encodeFloats(mind.norm.scale), ...(vary && { vary: storeExplore(vary) }), ...(learner.help > 0 && { help: learner.help }), ...(learner.easier > 0 && { easier: learner.easier }) }),
    );
    this.write(
      'view.json',
      JSON.stringify({
        generation: g,
        passed: tests.filter((r) => r.success).length,
        of: tests.length,
        attempts: tests
          .slice(0, KEEP_MOVEMENTS)
          .map((r) => ({ seed: r.seed, success: r.success, seconds: r.seconds, failed: r.failed, duration: r.duration, frames: encodeFloats(flatten(r.frames)) })),
      }),
    );
    let note = this.name;
    for (const row of [...(last ? [{ ...last, thinkingSeconds: Math.round(this.thinking) }] : []), ...rows]) {
      appendFileSync(`${this.dir}/log.jsonl`, `${JSON.stringify(row)}\n`);
      if (row.type === 'test') note += ` ${simHours(counters.simSteps).toFixed(2)} h: ${row.passed}/20, median ${row.median.toFixed(1)} s, best ${row.best.toFixed(1)} s, round ${row.generation}, ${Math.round(this.thinking)} s of computing`;
      else if (row.type === 'exam') note += `, EXAM ${row.passed}/100`;
      else if (row.type === 'end') this.learned = row.learnedAt !== null;
      if (row.type === 'end') note += row.learnedAt !== null ? ', LEARNED' : ', practice time used up';
    }
    // Last, so an interruption anywhere above only means that this slice is done again.
    this.save();
    return note;
  }
  private save(): void {
    const { mind, counters } = this.learner.snapshot;
    this.write('state.bin', serialize({ mind, counters, thinking: this.thinking }));
  }
}

export function flatten(frames: readonly Float32Array[]): Float32Array {
  const n = frames[0]?.length ?? 0;
  const out = new Float32Array(n * frames.length);
  frames.forEach((f, i) => out.set(f, i * n));
  return out;
}
