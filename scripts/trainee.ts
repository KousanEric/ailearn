// One AI of the Node trainer: a Learner whose log and brains are kept in files.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { worldHash } from '../src/train/config.ts';
import { type RunJobs, Learner, type Snapshot, TEST_EVERY, simHours } from '../src/train/learner.ts';
import type { Strategy } from '../src/train/strategies.ts';

/** Test attempts whose movements are kept, so the rooms page can show them. */
const KEEP_MOVEMENTS = 4;

const b64 = (a: Float32Array | Float64Array): string => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const f32 = (t: string): Float32Array => new Float32Array(Uint8Array.from(Buffer.from(t, 'base64')).buffer);
const f64 = (t: string): Float64Array => new Float64Array(Uint8Array.from(Buffer.from(t, 'base64')).buffer);

export class Trainee {
  readonly name: string;
  private readonly learner: Learner;
  private readonly dir: string;

  constructor(root: string, strategy: Strategy, seed: number, budget: number) {
    this.name = `${strategy.id}-s${seed}`;
    this.dir = `${root}/${this.name}`;
    mkdirSync(this.dir, { recursive: true });
    const { es, weights } = strategy;
    const config = JSON.stringify({ runSeed: seed, world: worldHash(), strategy: strategy.id, es, weights, testEvery: TEST_EVERY, budget }, null, 2);
    if (!existsSync(`${this.dir}/latest.json`)) {
      writeFileSync(`${this.dir}/config.json`, config);
      writeFileSync(`${this.dir}/log.jsonl`, '');
      this.learner = new Learner(strategy, seed, budget);
      return;
    }
    if (readFileSync(`${this.dir}/config.json`, 'utf8') !== config) throw new Error(`${this.name} was trained with other settings`);
    const saved = this.readLatest();
    this.learner = new Learner(strategy, seed, budget, saved);
    const rows = readFileSync(`${this.dir}/log.jsonl`, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    this.learner.finished = rows.some((r) => r.type === 'end');
    if (this.learner.finished) return;
    // Drop log lines from after the saved moment: that work is done again.
    const g = saved.state.generation;
    const keep = rows.filter((r) => (r.type === 'generation' ? r.generation <= g : r.generation < g));
    writeFileSync(`${this.dir}/log.jsonl`, keep.map((r) => `${JSON.stringify(r)}\n`).join(''));
  }

  get finished(): boolean {
    return this.learner.finished;
  }
  get generation(): number {
    return this.learner.generation;
  }
  get simSteps(): number {
    return this.learner.snapshot.counters.simSteps;
  }
  /** Also true right after a restart, so every room soon has something to show. */
  get testDue(): boolean {
    return this.learner.testDue;
  }

  private write(file: string, body: object): void {
    writeFileSync(`${this.dir}/${file}.tmp`, JSON.stringify(body));
    renameSync(`${this.dir}/${file}.tmp`, `${this.dir}/${file}`); // never leaves a half-written file
  }

  /** The complete training state, written before each test, so the test is simply repeated after a restart. */
  private saveLatest(): void {
    const { state: s, memory, counters } = this.learner.snapshot;
    this.write('latest.json', {
      generation: s.generation,
      params: b64(s.params),
      adamM: b64(s.adamM),
      adamV: b64(s.adamV),
      obsStats: b64(s.obsStats),
      mean: b64(s.norm.mean),
      scale: b64(s.norm.scale),
      memory,
      counters,
    });
  }
  private readLatest(): Snapshot {
    const s = JSON.parse(readFileSync(`${this.dir}/latest.json`, 'utf8'));
    const { attempts, simSteps, exams, goodTests, best } = s.counters;
    return {
      state: {
        generation: s.generation,
        params: f32(s.params),
        adamM: f32(s.adamM),
        adamV: f32(s.adamV),
        obsStats: f64(s.obsStats),
        norm: { mean: f32(s.mean), scale: f32(s.scale) },
      },
      memory: s.memory ?? {},
      counters: { attempts, simSteps, exams, goodTests, best },
      testedAt: -1,
    };
  }

  /** One step of learning. Returns a line worth printing, if any. */
  async advance(run: RunJobs): Promise<string | null> {
    const testing = this.learner.testDue;
    if (testing) this.saveLatest();
    const before = this.simSteps;
    const t0 = performance.now();
    const { rows, tests } = await this.learner.advance(run, KEEP_MOVEMENTS);
    if (testing) {
      const { state, counters } = this.learner.snapshot;
      const g = state.generation;
      this.write(`gen-${g}.json`, {
        runSeed: this.learner.seed,
        generation: g,
        attempts: counters.attempts,
        simSteps: counters.simSteps,
        params: b64(state.params),
        mean: b64(state.norm.mean),
        scale: b64(state.norm.scale),
      });
      this.write('view.json', {
        generation: g,
        passed: tests.filter((r) => r.success).length,
        of: tests.length,
        attempts: tests
          .slice(0, KEEP_MOVEMENTS)
          .map((r) => ({ seed: r.seed, success: r.success, seconds: r.seconds, failed: r.failed, duration: r.duration, frames: b64(flatten(r.frames)) })),
      });
    }
    let note = '';
    for (const row of rows) {
      const line = row.type === 'generation' ? { ...row, stepsPerSecond: Math.round((this.simSteps - before) / ((performance.now() - t0) / 1000)) } : row;
      appendFileSync(`${this.dir}/log.jsonl`, `${JSON.stringify(line)}\n`);
      if (row.type === 'test') note += `${this.name} gen ${row.generation}: ${row.passed}/20, median ${row.median.toFixed(1)} s, ${simHours(this.simSteps).toFixed(1)} h`;
      else if (row.type === 'exam') note += `, EXAM ${row.passed}/100`;
      else if (row.type === 'end') note += row.learnedAt !== null ? ', LEARNED' : ', practice time used up';
    }
    return note || null;
  }
}

function flatten(frames: readonly Float32Array[]): Float32Array {
  const n = frames[0]?.length ?? 0;
  const out = new Float32Array(n * frames.length);
  frames.forEach((f, i) => out.set(f, i * n));
  return out;
}
