// How strong is somebody who only ever meets opponents that get stronger too?
// Everybody practises against earlier versions of themselves, and all official matches together give one strength
// for every brain (Bradley-Terry model). Unlike Elo it does not depend on the order in which the matches were played.
import type { Rng } from '../sim/det.ts';

/** Some matches between two players. A draw is half a win for both. */
export interface Meeting {
  a: string;
  b: string;
  /** Wins of a, draws counted as half. */
  won: number;
  matches: number;
}
export interface Strength {
  /** The first brain has 1000. 400 more means 10 wins for every defeat. */
  points: number;
  /** Give or take: the true value is within this much in about 95 of 100 cases. */
  giveOrTake: number;
}

const SCALE = 400 / Math.LN10;
/** As if every two that met had also drawn a fifth of a match. Without it, somebody undefeated would be infinitely strong. */
const EXTRA = 0.2;

/** The strength of everybody. `first` always has exactly 1000 points. */
export function strengths(meetings: readonly Meeting[], first: string): Map<string, Strength> {
  const ids = [...new Set([first, ...meetings.flatMap((m) => [m.a, m.b])])];
  const at = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const won = new Float64Array(n);
  const met = Array.from({ length: n }, () => new Float64Array(n));
  for (const { a, b, won: w, matches } of meetings) {
    if (a === b || !(matches > 0) || !(w >= 0 && w <= matches)) throw new Error(`not a meeting: ${a} and ${b}, ${w} of ${matches}`);
    const [i, j] = [at.get(a)!, at.get(b)!];
    won[i]! += w;
    won[j]! += matches - w;
    met[i]![j]! += matches;
    met[j]![i]! += matches;
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (met[i]![j]! > 0) {
        met[i]![j]! += EXTRA;
        won[i]! += EXTRA / 2;
      }
  // Whoever has no chain of matches to the first brain cannot be compared with it.
  const reached = new Set([0]);
  for (const i of reached) met[i]!.forEach((m, j) => m > 0 && reached.add(j));
  if (reached.size < n) throw new Error(`never met the others: ${ids.filter((_, i) => !reached.has(i)).join(', ')}`);

  // Newton's method for the strengths s, with the first one fixed at 0: a beats b with probability 1 / (1 + e^(s_b - s_a)).
  const s = new Float64Array(n);
  const k = n - 1;
  let spread: Float64Array[] = [];
  for (let round = 0; round < 100 && k > 0; round++) {
    const slope = new Float64Array(k);
    const bend = Array.from({ length: k }, () => new Float64Array(k));
    for (let i = 1; i < n; i++) {
      slope[i - 1] = won[i]!;
      for (let j = 0; j < n; j++) {
        const m = met[i]![j]!;
        if (m === 0) continue;
        const p = 1 / (1 + Math.exp(s[j]! - s[i]!));
        slope[i - 1]! -= m * p;
        bend[i - 1]![i - 1]! += m * p * (1 - p);
        if (j > 0) bend[i - 1]![j - 1]! -= m * p * (1 - p);
      }
    }
    spread = inverse(bend);
    let largest = 0;
    const step = spread.map((row) => row.reduce((sum, x, j) => sum + x * slope[j]!, 0));
    for (const x of step) largest = Math.max(largest, Math.abs(x));
    const slower = Math.min(1, 1 / largest); // never more than one unit at once: far away the curve is almost flat
    step.forEach((x, i) => (s[i + 1]! += x * slower));
    if (largest < 1e-10) break;
  }
  return new Map(ids.map((id, i) => [id, { points: 1000 + SCALE * s[i]!, giveOrTake: i === 0 ? 0 : 1.96 * SCALE * Math.sqrt(spread[i - 1]![i - 1]!) }]));
}

/** Gauss-Jordan. The matrix is symmetric and positive, so no row has to be swapped. */
function inverse(matrix: readonly Float64Array[]): Float64Array[] {
  const n = matrix.length;
  const m = matrix.map((row, i) => Float64Array.from({ length: 2 * n }, (_, j) => (j < n ? row[j]! : j - n === i ? 1 : 0)));
  for (let c = 0; c < n; c++) {
    const top = m[c]!;
    const pivot = top[c]!;
    for (let j = 0; j < 2 * n; j++) top[j]! /= pivot;
    for (let r = 0; r < n; r++) {
      const f = m[r]![c]!;
      if (r === c || f === 0) continue;
      for (let j = 0; j < 2 * n; j++) m[r]![j]! -= f * top[j]!;
    }
  }
  return m.map((row) => row.slice(n));
}

/** The chance that the stronger of two wins, by their points. */
export const chance = (points: number, other: number): number => 1 / (1 + Math.exp((other - points) / SCALE));

/**
 * Whom to practise against, as a place in the list of saved brains, oldest first: half of the time the newest one,
 * 30% one of the last ten, 20% an older one. Old opponents stay in, so that nobody forgets how to beat them.
 */
export function pickOpponent(saved: number, rng: Rng): number {
  if (saved < 1) throw new Error('nobody to practise with');
  const u = rng.uniform();
  const newest = saved - 1;
  if (u < 0.5) return newest;
  const recent = Math.max(0, saved - 10);
  const [from, to] = u < 0.8 || recent === 0 ? [recent, saved] : [0, recent];
  return Math.min(to - 1, from + Math.floor(rng.uniform() * (to - from)));
}

/** The opponents of an official test: up to ten, evenly from the first saved brain to the newest. */
export function testOpponents(saved: number): number[] {
  if (saved <= 10) return Array.from({ length: saved }, (_, i) => i);
  return Array.from({ length: 10 }, (_, i) => Math.round((i * (saved - 1)) / 9));
}
