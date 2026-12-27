// The comparisons promised in docs/EXPERIMENT.md and docs/EXPERIMENT-EVENTS.md. Written before the official runs.
import type { EventId } from '../sim/events.ts';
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

/**
 * How different the AIs of one room can be: the hours the quickest one needed (null: nobody has learned it), and how long the
 * worst of the others held on in its last test (null: everybody has learned it). Whoever passes the exam stops practising, so
 * the quickest one has practised less than the others, not equally long.
 */
export function extremes(ais: readonly Pick<LiveAi, 'learnedAt' | 'tests'>[]): { quickest: number | null; worst: number | null } {
  const all = ais.map(outcome);
  const [able, others] = [all.filter((o) => o.hoursToLearn < Infinity), all.filter((o) => o.hoursToLearn === Infinity)];
  return { quickest: able.length ? Math.min(...able.map((o) => o.hoursToLearn)) : null, worst: others.length ? Math.min(...others.map((o) => o.lastHold)) : null };
}

/** Every AI of one room against every AI of the other. A tie counts half. */
export function pairsWon(a: readonly number[], b: readonly number[], better: (x: number, y: number) => boolean): number {
  let won = 0;
  for (const x of a) for (const y of b) won += better(x, y) ? 1 : better(y, x) ? 0 : 0.5;
  return won;
}
/**
 * How strict we are: with no real difference between two rooms, they may look different in at most 8 of 252 cases (3.2%),
 * either way round. That is what "23 of 25 pairs" means for 5 against 5, the rule the first final began with.
 */
const BY_CHANCE = [8, 252] as const;
/**
 * The pairs needed to call two rooms different, for rooms of any size: 23 of 25 for 5 against 5, 79 of 100 for 10 against 10.
 * Counted, not estimated: of all ways to deal the places to the AIs of two equal rooms, how many come out this uneven?
 * Infinity if there are so few AIs that even winning every pair happens too often by chance.
 */
export function needed(n: number, m: number): number {
  // ways[a][b][u]: orders of a AIs and b AIs in which the first room wins u pairs. The last place belongs to one of the two rooms.
  const ways: number[][][] = [];
  for (let a = 0; a <= n; a++) {
    ways.push([]);
    for (let b = 0; b <= m; b++) {
      ways[a]!.push(Array.from({ length: a * b + 1 }, (_, u) => (a && b ? (ways[a - 1]![b]![u - b] ?? 0) + (ways[a]![b - 1]![u] ?? 0) : 1)));
    }
  }
  const count = ways[n]![m]!;
  const all = count.reduce((s, x) => s + x, 0);
  let uneven = 0;
  let won = Infinity;
  for (let u = n * m; u > (n * m) / 2; u--) {
    uneven += 2 * count[u]!;
    if (uneven * BY_CHANCE[1] > all * BY_CHANCE[0]) break; // whole numbers only, so nothing is rounded
    won = u;
  }
  return won;
}
export type Verdict = 'first' | 'second' | 'no clear difference';
/** `won`: pairs won by the first room, with n AIs, against the second, with m. */
export function verdict(won: number, n: number, m: number): Verdict {
  const enough = needed(n, m);
  return won >= enough ? 'first' : n * m - won >= enough ? 'second' : 'no clear difference';
}

/**
 * Events with several levels, by the rules of docs/EXPERIMENT-EVENTS.md: whoever got to a higher level is better,
 * and at the same level whoever needed fewer hours of practice to get there.
 */
export const higher = (a: Pick<LiveAi, 'climb'>, b: Pick<LiveAi, 'climb'>): boolean => {
  const [x, y] = [a.climb?.passed ?? [], b.climb?.passed ?? []];
  return x.length > y.length || (x.length === y.length && (x.at(-1) ?? 0) < (y.at(-1) ?? 0));
};
/** Two rooms of a final with several levels: in how many pairs is the AI of the first one better, and is that enough? */
export function compareClimbs(a: readonly LiveAi[], b: readonly LiveAi[]): { won: number; pairs: number; verdict: Verdict } {
  const won = a.reduce((sum, x) => sum + b.reduce((s, y) => s + (higher(x, y) ? 1 : higher(y, x) ? 0 : 0.5), 0), 0);
  return { won, pairs: a.length * b.length, verdict: verdict(won, a.length, b.length) };
}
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

export interface Final {
  /** The five that suit the event best, by its qualifier, and pure luck as the control group. */
  rooms: readonly AlgorithmId[];
  /** AIs in every room. All of them have to finish before anything is called a result. */
  perRoom: number;
}
export const FINALS: Partial<Record<EventId, Final>> = {
  chair: { rooms: ['es', 'ppo', 'td3', 'sac', 'mbpo', 'luck'], perRoom: 10 },
  backs: { rooms: ['es', 'grpo', 'ppo', 'td3', 'sac', 'luck'], perRoom: 5 },
  race: { rooms: ['grpo', 'ppo', 'td3', 'sac', 'mbpo', 'luck'], perRoom: 5 },
};
interface Question {
  hypothesis: string;
  first: AlgorithmId;
  second: AlgorithmId;
}
const BETWEEN: readonly Question[] = [
  { hypothesis: 'H2', first: 'ppo', second: 'es' },
  { hypothesis: 'H3', first: 'sac', second: 'ppo' },
  { hypothesis: 'H4', first: 'mbpo', second: 'sac' },
  { hypothesis: 'H5', first: 'sac', second: 'td3' },
];
/** The only comparisons that count as results: H1 to H5, as far as both ways of practising are in this final. Everything else is a hint. */
export const planned = (rooms: readonly AlgorithmId[]): Question[] => [
  ...rooms.filter((id) => id !== 'luck').map((first) => ({ hypothesis: 'H1', first, second: 'luck' as const })),
  ...BETWEEN.filter((q) => rooms.includes(q.first) && rooms.includes(q.second)),
];

export function compareRooms(a: RoomSummary, b: RoomSummary): { byHours: number; hours: Verdict; byHold: number; hold: Verdict; pairs: number } {
  const [n, m] = [a.ais.length, b.ais.length];
  const byHours = pairsWon(a.ais.map((x) => x.hoursToLearn), b.ais.map((x) => x.hoursToLearn), (x, y) => x < y);
  const byHold = pairsWon(a.ais.map((x) => x.lastHold), b.ais.map((x) => x.lastHold), (x, y) => x > y);
  return { byHours, hours: verdict(byHours, n, m), byHold, hold: verdict(byHold, n, m), pairs: n * m };
}
