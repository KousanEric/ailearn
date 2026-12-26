// One AI that practises, learns and is tested. Pure logic: no files, no browser, no threads.
// The Node trainer and the browser trainer both use this, so they learn in exactly the same way.
import type { AttemptResult, RewardParts } from '../sim/attempt.ts';
import { TIMESTEP } from '../sim/chairModel.ts';
import { EVENTS } from '../sim/events.ts';
import { levelAt } from '../sim/judge.ts';
import { type Algorithm, type Mind } from './algorithms/common.ts';
import { TASKS, type Task } from './config.ts';
import { TEST_SEEDS, examSeeds } from './es.ts';
import type { Job, JobResult } from './rollouts.ts';

/** Runs jobs somewhere and returns the results in job order. May throw to stop: nothing is lost then. */
export type RunJobs = (jobs: Omit<Job, 'id'>[]) => Promise<JobResult[]>;

/** Every AI is tested after the same amount of practice, whatever its algorithm calls a round: 15 simulated minutes. */
export const TEST_EVERY = (15 * 60) / TIMESTEP;
export const PASS_TO_SIT_EXAM = 16; // of 20, twice in a row
export const PASS_EXAM = 80; // of 100

export interface Counters {
  attempts: number;
  /** Practice so far, in physics steps. Tests and exams do not count: nothing is learned from them. */
  simSteps: number;
  nextTest: number;
  exams: number;
  goodTests: number;
  best: number;
  /** How much the sling carries during practice, or how much of the way to this level is still missing (see Task). */
  help?: number;
  /** Tries since the last time it was decided about that, and how far they got in all. Only while there are too few to decide. */
  waiting?: { tries: number; reached: number };
}
/**
 * So many tries decide together about the sling. PPO, GRPO and ES always have at least that many in one round.
 * The others may have one or two, and then a single lucky try was enough to shorten the sling (D-105).
 */
const TRIES_TO_DECIDE = 16;
const newCounters = (): Counters => ({ attempts: 0, simSteps: 0, nextTest: 0, exams: 0, goodTests: 0, best: 0 });
/** Everything needed to continue later as if nothing had happened. */
export interface Snapshot {
  mind: Mind;
  counters: Counters;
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
  help?: number;
  easier?: number;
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
  /** Averages of what only this event measures. */
  facts: Record<string, number>;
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

export const chunk = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const averages = (rows: readonly Record<string, number>[]): Record<string, number> =>
  Object.fromEntries(Object.keys(rows[0] ?? {}).map((n) => [n, +mean(rows.map((r) => r[n] as number)).toFixed(4)]));
export const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? (s[h] as number) : ((s[h - 1] as number) + (s[h] as number)) / 2;
};
export const simHours = (steps: number): number => (steps * TIMESTEP) / 3600;
export const passedCount = (results: readonly AttemptResult[]): number => results.filter((r) => r.success).length;

/**
 * The same AI at the beginning of the next level, or of the duels. Its rounds go on counting; its practice starts at zero.
 * `same`: it goes on with what it can do already and has nothing new to find, as in the duels or on a ramp.
 */
export function graduated(algorithm: Algorithm, mind: Mind, same = false): Snapshot {
  algorithm.graduate?.(mind, same);
  return { mind, counters: newCounters() };
}

export class Learner {
  readonly algorithm: Algorithm;
  readonly seed: number;
  readonly task: Task;
  finished = false;
  private readonly budget: number;
  private s: Snapshot;

  /** `budget`: practice in physics steps after which it stops, learned or not. */
  constructor(algorithm: Algorithm, seed: number, budget = Infinity, from?: Snapshot, task = TASKS.chair[1]) {
    this.algorithm = algorithm;
    this.seed = seed;
    this.budget = budget;
    this.task = task;
    const { brain } = EVENTS[task.event];
    this.s = from ?? { mind: algorithm.start(seed, brain), counters: newCounters() };
    // What an event says about its brains holds for stored ones too: old runs did not write the size down, or not all of it.
    const { mind } = this.s as { mind: Partial<Record<'notebook' | 'dreams', Partial<Mind>>> & Partial<Mind> };
    for (const part of [mind, mind.notebook, mind.dreams]) if (part) part.shape = brain;
  }

  get snapshot(): Snapshot {
    return this.s;
  }
  get generation(): number {
    return this.s.mind.round;
  }
  private get aid(): number {
    return this.s.counters.help ?? this.task.sling?.first ?? (this.task.ramp ? 1 : 0);
  }
  /** How much the sling carries in the next round of practice. */
  get help(): number {
    return this.task.ramp ? 0 : this.aid;
  }
  /** How much of the way to this level is still missing in the next round of practice. */
  get easier(): number {
    return this.task.ramp ? this.aid : 0;
  }
  get testDue(): boolean {
    return this.s.counters.simSteps >= this.s.counters.nextTest;
  }

  /** One test if it is due, otherwise one round of practice and learning. Nothing changes before all work is done. */
  async advance(run: RunJobs, keepMovements = 0): Promise<{ rows: Row[]; tests: AttemptResult[] }> {
    if (this.testDue) return this.test(run, keepMovements);
    return { rows: [await this.practise(run)], tests: [] };
  }

  private async practise(run: RunJobs): Promise<GenerationRow> {
    const { algorithm, seed, s, task } = this;
    const { aid, help, easier } = this;
    const done = await run(algorithm.plan(s.mind, seed, { ...task, ...(help > 0 && { help }), ...(easier > 0 && { easier }) }));
    const results = done.flatMap((r) => r.results);
    algorithm.learn(s.mind, seed, done);
    const c = s.counters;
    c.attempts += results.length;
    c.simSteps += results.reduce((a, r) => a + r.physicsSteps, 0);
    const rule = task.ramp ? { less: 1 / task.ramp.steps, enough: task.ramp.enough } : task.sling;
    if (rule && aid > 0) {
      const tries = (c.waiting?.tries ?? 0) + results.length;
      const reached = results.reduce((a, r) => a + r.seconds, c.waiting?.reached ?? 0);
      if (tries < TRIES_TO_DECIDE) c.waiting = { tries, reached };
      else {
        delete c.waiting;
        if (reached / tries >= rule.enough * levelAt(EVENTS[task.event].goal, task.level)) c.help = Math.max(0, +(aid - rule.less).toFixed(4));
      }
    }
    const scores = results.map((r) => r.score);
    return {
      type: 'generation',
      generation: s.mind.round,
      attempts: c.attempts,
      simSteps: c.simSteps,
      mean: mean(scores),
      max: Math.max(...scores),
      parts: averages(results.map((r) => r.parts)),
      bestSeconds: Math.max(...results.map((r) => r.seconds)),
      ...(task.sling && { help }),
      ...(task.ramp && { easier }),
    };
  }

  private async attempts(run: RunJobs, seeds: readonly number[], keepMovements: number): Promise<AttemptResult[]> {
    const { params, norm } = this.s.mind;
    const jobs = chunk(seeds, 4).map((part, i) => ({
      ...this.task,
      params,
      norm,
      record: i * 4 < keepMovements,
      kind: { test: { seeds: part } },
    }));
    return (await run(jobs)).flatMap((r) => r.results);
  }

  private async test(run: RunJobs, keepMovements: number): Promise<{ rows: Row[]; tests: AttemptResult[] }> {
    const g = this.generation;
    const c = { ...this.s.counters };
    const tests = await this.attempts(run, TEST_SEEDS, keepMovements);
    const seconds = tests.map((r) => r.seconds);
    const passed = passedCount(tests);
    const failed: Record<string, number> = {};
    for (const r of tests) if (r.failed) failed[r.failed] = (failed[r.failed] ?? 0) + 1;
    c.best = Math.max(c.best, ...seconds);
    c.goodTests = passed >= PASS_TO_SIT_EXAM ? c.goodTests + 1 : 0;
    while (c.nextTest <= c.simSteps) c.nextTest += TEST_EVERY;
    const hours = simHours(c.simSteps);
    const rows: Row[] = [
      {
        type: 'test',
        generation: g,
        passed,
        of: tests.length,
        median: median(seconds),
        best: c.best,
        seconds: seconds.map((x) => +x.toFixed(3)),
        failed,
        facts: averages(tests.map((r) => r.facts)),
        attempts: c.attempts,
        simHours: hours,
      },
    ];
    let learned = false;
    if (c.goodTests >= 2) {
      const exam = await this.attempts(run, examSeeds(c.exams), 0);
      c.exams++;
      c.goodTests = 0;
      learned = passedCount(exam) >= PASS_EXAM;
      rows.push({ type: 'exam', generation: g, passed: passedCount(exam), of: exam.length, median: median(exam.map((r) => r.seconds)) });
    }
    if (learned || c.simSteps >= this.budget) {
      this.finished = true;
      rows.push({ type: 'end', learnedAt: learned ? g : null, generation: g, simHours: hours });
    }
    this.s = { ...this.s, counters: c };
    return { rows, tests };
  }
}
