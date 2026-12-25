// What is known about one training run, built only from the rows its trainer really wrote.
import type { RewardParts } from '../sim/attempt.ts';
import { PASS_EXAM, type Row, simHours } from './learner.ts';

export interface TestPoint {
  generation: number;
  passed: number;
  of: number;
  median: number;
  best: number; // best test attempt so far
  simHours: number;
}
export interface History {
  generation: number;
  attempts: number;
  simHours: number;
  tests: TestPoint[];
  exams: { generation: number; passed: number; of: number }[];
  /** Average score parts of the newest generation, per second. */
  parts: RewardParts | null;
  finished: boolean;
  learnedAt: number | null;
}

export const emptyHistory = (): History => ({ generation: 0, attempts: 0, simHours: 0, tests: [], exams: [], parts: null, finished: false, learnedAt: null });

export function addRow(h: History, row: Row): void {
  switch (row.type) {
    case 'generation':
      h.generation = row.generation;
      h.attempts = row.attempts;
      h.simHours = simHours(row.simSteps);
      h.parts = row.parts ?? null;
      break;
    case 'test':
      h.tests.push({ generation: row.generation, passed: row.passed, of: row.of, median: row.median, best: row.best, simHours: row.simHours });
      break;
    case 'exam':
      h.exams.push({ generation: row.generation, passed: row.passed, of: row.of });
      break;
    case 'end':
      h.finished = true;
      h.learnedAt = row.learnedAt;
  }
}

/** Real events worth telling. Words for them live in src/ui/words.ts. */
export type Milestone =
  | { kind: 'held'; generation: number; seconds: number }
  | { kind: 'passed'; generation: number; passed: number; of: number }
  | { kind: 'exam'; generation: number; passed: number; of: number; learned: boolean };

export function milestones(h: Pick<History, 'tests' | 'exams'>): Milestone[] {
  const out: Milestone[] = [];
  let bestSeconds = 0;
  let bestPassed = 0;
  for (const t of h.tests) {
    const { generation, passed, of } = t;
    const seconds = [10, 5, 3, 1].find((s) => t.best >= s && bestSeconds < s);
    const count = [20, 16, 10, 5, 1].find((n) => passed >= n && bestPassed < n);
    if (count) out.push({ kind: 'passed', generation, passed, of });
    else if (seconds) out.push({ kind: 'held', generation, seconds });
    bestSeconds = Math.max(bestSeconds, t.best);
    bestPassed = Math.max(bestPassed, passed);
  }
  for (const { generation, passed, of } of h.exams) out.push({ kind: 'exam', generation, passed, of, learned: passed >= PASS_EXAM });
  return out.sort((a, b) => a.generation - b.generation);
}

/**
 * The brains that are published with a finished run: the untrained one, the last one, all where something worth telling
 * happened, and others evenly spread in between, until there are `most`. The numbers of all other tests are published too.
 */
export function keptBrains(h: Pick<History, 'tests' | 'exams'>, most = 24): number[] {
  const all = h.tests.map((t) => t.generation);
  const told = milestones(h).map((m) => m.generation);
  const kept = new Set([all[0], all.at(-1), ...told].filter((g) => g !== undefined && all.includes(g)) as number[]);
  // Again and again the test in the middle of the longest stretch without a brain.
  while (kept.size < Math.min(most, all.length)) {
    const at = all.flatMap((g, i) => (kept.has(g) ? [i] : []));
    const from = at.slice(1).reduce((best, _, i) => (at[i + 1]! - at[i]! > at[best + 1]! - at[best]! ? i : best), 0);
    kept.add(all[Math.floor((at[from]! + at[from + 1]!) / 2)]!);
  }
  return all.filter((g) => kept.has(g));
}

/** Generations since the best test result last improved. */
export function stuckFor(h: Pick<History, 'tests'>): number {
  let last = 0;
  let bestSeconds = 0;
  let bestPassed = 0;
  for (const t of h.tests) {
    if (t.passed > bestPassed || t.best > bestSeconds) last = t.generation;
    bestSeconds = Math.max(bestSeconds, t.best);
    bestPassed = Math.max(bestPassed, t.passed);
  }
  return (h.tests.at(-1)?.generation ?? 0) - last;
}
