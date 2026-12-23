// One AI that learns. Pure logic: no files, no browser, no threads.
// The Node trainer and the browser trainer both use this, so they learn in exactly the same way.
import { type AttemptResult, REWARD_PARTS, type RewardParts } from '../sim/chairAttempt.ts';
import { TIMESTEP } from '../sim/chairModel.ts';
import { neutralNorm } from '../sim/policy.ts';
import { type EsState, TEST_SEEDS, examSeeds, newState, trainingSeed } from './es.ts';
import type { Job, JobResult } from './rollouts.ts';
import { type Memory, type Strategy, learn, randomBrain } from './strategies.ts';

/** Runs jobs somewhere and returns the results in job order. May throw to stop: nothing is lost then. */
export type RunJobs = (jobs: Omit<Job, 'id'>[]) => Promise<JobResult[]>;

export const TEST_EVERY = 10;
export const PASS_TO_SIT_EXAM = 16; // of 20, twice in a row
export const PASS_EXAM = 80; // of 100

export interface Counters {
  attempts: number;
  simSteps: number;
  exams: number;
  goodTests: number;
  best: number;
}
/** Everything needed to continue later as if nothing had happened. */
export interface Snapshot {
  state: EsState;
  memory: Memory;
  counters: Counters;
  testedAt: number;
}

export interface GenerationRow {
  type: 'generation';
  generation: number;
  attempts: number;
  simSteps: number;
  mean: number;
  max: number;
  parts: RewardParts;
  bestSeconds: number;
}
export interface TestRow {
  type: 'test';
  generation: number;
  passed: number;
  of: number;
  median: number;
  best: number;
  seconds: number[];
  failed: Record<string, number>;
  feetLoad: number;
  attempts: number;
  simHours: number;
}
export interface ExamRow {
  type: 'exam';
  generation: number;
  passed: number;
  of: number;
  median: number;
}
export interface EndRow {
  type: 'end';
  learnedAt: number | null;
  generation: number;
  simHours: number;
}
export type Row = GenerationRow | TestRow | ExamRow | EndRow;

const chunk = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
export const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? (s[h] as number) : ((s[h - 1] as number) + (s[h] as number)) / 2;
};
export const simHours = (steps: number): number => (steps * TIMESTEP) / 3600;
export const passedCount = (results: readonly AttemptResult[]): number => results.filter((r) => r.success).length;

export class Learner {
  readonly strategy: Strategy;
  readonly seed: number;
  finished = false;
  private readonly budget: number;
  private s: Snapshot;

  constructor(strategy: Strategy, seed: number, budget = Infinity, from?: Snapshot) {
    this.strategy = strategy;
    this.seed = seed;
    this.budget = budget;
    this.s = from ?? {
      state: { ...newState(seed), norm: neutralNorm() },
      memory: {},
      counters: { attempts: 0, simSteps: 0, exams: 0, goodTests: 0, best: 0 },
      testedAt: -1,
    };
  }

  get snapshot(): Snapshot {
    return this.s;
  }
  get generation(): number {
    return this.s.state.generation;
  }
  get testDue(): boolean {
    return this.generation % TEST_EVERY === 0 && this.s.testedAt !== this.generation;
  }

  /** One test if it is due, otherwise one generation. State changes only after all work is done. */
  async advance(run: RunJobs, keepMovements = 0): Promise<{ rows: Row[]; tests: AttemptResult[] }> {
    if (this.testDue) return this.test(run, keepMovements);
    return { rows: [await this.train(run)], tests: [] };
  }

  private async train(run: RunJobs): Promise<GenerationRow> {
    const { strategy, seed: runSeed, s } = this;
    const g = s.state.generation;
    const seed = trainingSeed(runSeed, g);
    const samples = Array.from({ length: 2 * strategy.es.pairs }, (_, i) => i);
    const common = { level: 1 as const, weights: strategy.weights, free: false, norm: s.state.norm };
    const jobs = strategy.learns
      ? chunk(samples, 4).map((part) => ({
          ...common,
          params: s.state.params,
          kind: { train: { sigma: strategy.sigma(g), runSeed, generation: g, seed, samples: part } },
        }))
      : samples.map((i) => ({ ...common, params: randomBrain(runSeed, g, i), kind: { train: { sigma: 0, runSeed, generation: g, seed, samples: [0] } } }));
    const done = await run(jobs);
    const results = done.flatMap((r) => r.results);
    const scores = results.map((r) => r.score);
    const counters = {
      ...s.counters,
      attempts: s.counters.attempts + results.length,
      simSteps: s.counters.simSteps + results.reduce((a, r) => a + r.physicsSteps, 0),
    };
    const next = learn(strategy, s.state, s.memory, runSeed, results, done.flatMap((r) => r.obsStats));
    this.s = { state: next.state, memory: next.memory, counters, testedAt: s.testedAt };
    return {
      type: 'generation',
      generation: g + 1,
      attempts: counters.attempts,
      simSteps: counters.simSteps,
      mean: mean(scores),
      max: Math.max(...scores),
      parts: Object.fromEntries(REWARD_PARTS.map((n) => [n, +mean(results.map((r) => r.parts[n])).toFixed(4)])) as RewardParts,
      bestSeconds: Math.max(...results.map((r) => r.seconds)),
    };
  }

  private async attempts(run: RunJobs, seeds: readonly number[], keepMovements: number): Promise<AttemptResult[]> {
    const { params, norm } = this.s.state;
    const jobs = chunk(seeds, 4).map((part, i) => ({
      level: 1 as const,
      weights: this.strategy.weights,
      free: false,
      params,
      norm,
      record: i * 4 < keepMovements,
      kind: { test: { seeds: part } },
    }));
    return (await run(jobs)).flatMap((r) => r.results);
  }

  private async test(run: RunJobs, keepMovements: number): Promise<{ rows: Row[]; tests: AttemptResult[] }> {
    const { s } = this;
    const g = s.state.generation;
    const tests = await this.attempts(run, TEST_SEEDS, keepMovements);
    const seconds = tests.map((r) => r.seconds);
    const passed = passedCount(tests);
    const failed: Record<string, number> = {};
    for (const r of tests) if (r.failed) failed[r.failed] = (failed[r.failed] ?? 0) + 1;
    const counters = { ...s.counters, best: Math.max(s.counters.best, ...seconds), goodTests: passed >= PASS_TO_SIT_EXAM ? s.counters.goodTests + 1 : 0 };
    const hours = simHours(counters.simSteps);
    const rows: Row[] = [
      {
        type: 'test',
        generation: g,
        passed,
        of: tests.length,
        median: median(seconds),
        best: counters.best,
        seconds: seconds.map((x) => +x.toFixed(3)),
        failed,
        feetLoad: mean(tests.map((r) => r.feetLoad)),
        attempts: counters.attempts,
        simHours: hours,
      },
    ];
    let learned = false;
    if (counters.goodTests >= 2) {
      const exam = await this.attempts(run, examSeeds(counters.exams), 0);
      counters.exams++;
      counters.goodTests = 0;
      learned = passedCount(exam) >= PASS_EXAM;
      rows.push({ type: 'exam', generation: g, passed: passedCount(exam), of: exam.length, median: median(exam.map((r) => r.seconds)) });
    }
    if (learned || counters.simSteps >= this.budget) {
      this.finished = true;
      rows.push({ type: 'end', learnedAt: learned ? g : null, generation: g, simHours: hours });
    }
    this.s = { ...s, counters, testedAt: g };
    return { rows, tests };
  }
}
