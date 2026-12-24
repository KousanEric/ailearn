// The comparison promised in docs/EXPERIMENT.md. Written before the official runs.
import type { AlgorithmId } from './algorithms/index.ts';
import type { LiveAi } from './exported.ts';
import { median } from './learner.ts';

/** What counts of one AI: when it learned the task (Infinity: it did not), and how long it held on in its last test. */
export interface Outcome {
  hoursToLearn: number;
  lastHold: number;
}
export const outcome = (a: Pick<LiveAi, 'learnedAt' | 'tests'>): Outcome => ({
  hoursToLearn: a.learnedAt === null ? Infinity : (a.tests.find((t) => t.generation === a.learnedAt)?.simHours ?? Infinity),
  lastHold: a.tests.at(-1)?.median ?? 0,
});

/** Every AI of one room against every AI of the other. A tie counts half. */
export function pairsWon(a: readonly number[], b: readonly number[], better: (x: number, y: number) => boolean): number {
  let won = 0;
  for (const x of a) for (const y of b) won += better(x, y) ? 1 : better(y, x) ? 0 : 0.5;
  return won;
}
/** 23 of 25 pairs: with no real difference, 5 against 5 come out this uneven in 3.2% of cases (either way round). */
export const NEEDED = 23 / 25;
export type Verdict = 'first' | 'second' | 'no clear difference';
export function verdict(won: number, pairs: number): Verdict {
  return won >= NEEDED * pairs ? 'first' : pairs - won >= NEEDED * pairs ? 'second' : 'no clear difference';
}

/**
 * Events with several levels, by the rules of docs/EXPERIMENT-EVENTS.md: whoever got to a higher level is better,
 * and at the same level whoever needed fewer hours of practice to get there.
 */
export const higher = (a: Pick<LiveAi, 'climb'>, b: Pick<LiveAi, 'climb'>): boolean => {
  const [x, y] = [a.climb?.passed ?? [], b.climb?.passed ?? []];
  return x.length > y.length || (x.length === y.length && (x.at(-1) ?? 0) < (y.at(-1) ?? 0));
};
/** Every AI meets every AI of the other rooms. A win is a point, a tie half a point. */
export function tournament(rooms: readonly AlgorithmId[], ais: readonly LiveAi[]): Map<AlgorithmId, number> {
  const of = (id: AlgorithmId): LiveAi[] => ais.filter((a) => a.strategy === id);
  return new Map(
    rooms.map((id) => {
      let points = 0;
      for (const mine of of(id)) for (const other of ais) if (other.strategy !== id && rooms.includes(other.strategy)) points += higher(mine, other) ? 1 : higher(other, mine) ? 0 : 0.5;
      return [id, points];
    }),
  );
}
/** The best AI of a room first. */
export const byHeight = (ais: readonly LiveAi[]): LiveAi[] => [...ais].sort((a, b) => Number(higher(b, a)) - Number(higher(a, b)));

export interface RoomSummary {
  id: AlgorithmId;
  ais: Outcome[];
  learned: number;
  /** Middle value, Infinity if fewer than half have learned it. */
  hours: number;
  hold: number;
  /** Worst and best AI: how reliable is this way of practising? */
  holdRange: [number, number];
}
export function summarise(id: AlgorithmId, ais: readonly LiveAi[]): RoomSummary {
  const o = ais.map(outcome);
  const holds = o.map((x) => x.lastHold);
  return {
    id,
    ais: o,
    learned: o.filter((x) => x.hoursToLearn < Infinity).length,
    hours: median(o.map((x) => x.hoursToLearn)),
    hold: holds.reduce((s, x) => s + x, 0) / holds.length,
    holdRange: [Math.min(...holds), Math.max(...holds)],
  };
}

/** The only comparisons that count as results: H1 to H5, for the chair. Everything else is a hint. */
export const PLANNED: readonly { hypothesis: string; first: AlgorithmId; second: AlgorithmId }[] = [
  ...(['es', 'ppo', 'td3', 'sac', 'mbpo'] as const).map((first) => ({ hypothesis: 'H1', first, second: 'luck' as const })),
  { hypothesis: 'H2', first: 'ppo', second: 'es' },
  { hypothesis: 'H3', first: 'sac', second: 'ppo' },
  { hypothesis: 'H4', first: 'mbpo', second: 'sac' },
  { hypothesis: 'H5', first: 'sac', second: 'td3' },
];

export function compareRooms(a: RoomSummary, b: RoomSummary): { byHours: number; hours: Verdict; byHold: number; hold: Verdict; pairs: number } {
  const pairs = a.ais.length * b.ais.length;
  const byHours = pairsWon(a.ais.map((x) => x.hoursToLearn), b.ais.map((x) => x.hoursToLearn), (x, y) => x < y);
  const byHold = pairsWon(a.ais.map((x) => x.lastHold), b.ais.map((x) => x.lastHold), (x, y) => x > y);
  return { byHours, hours: verdict(byHours, pairs), byHold, hold: verdict(byHold, pairs), pairs };
}
