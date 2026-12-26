// The league of the hopping duel and of log rolling. Every two players have a room of their own, and a table shows who is the best.
// Five players make ten pairs, and so ten rooms.
// Practice is something different: there an AI only meets its own past. Here the brains learn nothing any more.
import { type How, MATCH_TIME, placeFor } from '../sim/attempt.ts';
import type { Arena, BattleId } from '../sim/battles.ts';
import type { LevelId } from '../sim/judge.ts';
import type { Policy } from '../sim/policy.ts';
import type { AlgorithmId } from './algorithms/index.ts';
import { type Meeting, type Strength, strengths } from './strength.ts';

/** Matches in every room, half of them from each side. One match alone would mostly show who was lucky. */
export const MATCHES = 100;
/** Starts that nobody has met in practice (top bit set), in an official test (3,000,000) or in an exam. */
export const LEAGUE_SEEDS = 4_000_000;
/** Those of the matches that decide who plays for a way of practising. */
export const GROUP_SEEDS = 5_000_000;
/** Those of the question what the players could still do alone when their matches began. */
export const ALONE_SEEDS = 8_100_000;
/** The same AI as it was after the basics, before the first of its matches. */
export const beforeOf = (name: string): string => `${name}-before`;
/** The control group: a brain that has never practised anything. It is not a player, its matches only show what 1000 points mean. */
export const BEGINNER = 'generation-0';

export interface Player {
  /** "<strategy>-s<number>" */
  name: string;
  strategy: AlgorithmId;
  number: number;
  /** Where its brain is stored. */
  folder: string;
  generation: number;
}
export interface Played {
  seed: number;
  /** Who won; null for a draw. */
  winner: 'a' | 'b' | null;
  seconds: number;
  how: How | null;
  /** Why a lost and why b lost. */
  lost: [string | null, string | null];
  /** The simulation went wrong: does not count for anybody. */
  void: boolean;
}
export interface Room {
  a: string;
  b: string;
  matches: Played[];
}
export interface League {
  /** Missing in leagues from before log rolling had one: the hopping duel. */
  event?: BattleId;
  /** A match was a draw after so many seconds. Missing in leagues from before D-111. */
  matchTime?: number;
  /** true: nobody has practised a match yet. They only know the basics. */
  basics: boolean;
  players: Player[];
  /** Ways of practising without a graduate: they have failed the basics, or they are still at it. */
  absent?: { failed: AlgorithmId[]; practising: AlgorithmId[] };
  rooms: Room[];
  /** Everybody against the beginner. These are not rooms of the league. */
  control: Room[];
  /** Everybody, also who does not play in the league, against itself before its first match. No points either. Missing in trial runs. */
  before?: Room[];
  /** How many of so many new tries everybody passed alone, right before its first match, on the level that is like a match. Missing if that was the last level of the basics. */
  alone?: { level: LevelId; tries: number; passed: Record<string, number> };
  /** Ways of practising with several AIs: the rooms in which they found out who plays for them. */
  groups: { strategy: AlgorithmId; players: Player[]; rooms: Room[] }[];
}

export const pairs = (names: readonly string[]): [string, string][] => names.flatMap((a, i) => names.slice(i + 1).map((b): [string, string] => [a, b]));
/** All rooms have the same starts, so nobody gets easier ones. */
export const starts = (first = LEAGUE_SEEDS): number[] => Array.from({ length: MATCHES }, (_, i) => first + i);

/** All matches of one room. The same brains and the same seeds give the same room again, here and in the browser. */
export function playRoom(arena: Arena, [a, b]: readonly [string, string], brains: readonly [Policy, Policy], seeds: readonly number[], limit = MATCH_TIME): Room {
  const matches = seeds.map((seed): Played => {
    const place = placeFor(seed); // where a begins
    const m = arena.match(place === 0 ? brains : [brains[1], brains[0]], seed, { limit });
    return { seed, winner: m.winner === null ? null : m.winner === place ? 'a' : 'b', seconds: +m.seconds.toFixed(3), how: m.how, lost: [m.losses[place] ?? null, m.losses[1 - place] ?? null], void: m.void !== null };
  });
  return { a, b, matches };
}
export interface Score {
  a: number;
  b: number;
  drawn: number;
}
export function score(rooms: readonly Pick<Room, 'matches'>[]): Score {
  const all = rooms.flatMap((r) => r.matches).filter((m) => !m.void);
  const count = (w: Played['winner']): number => all.filter((m) => m.winner === w).length;
  return { a: count('a'), b: count('b'), drawn: count(null) };
}
/**
 * Has a become stronger than b, which is the same AI before its first match? In 100 matches two equally strong brains
 * get 40 to 60 points each, more than 19 times out of 20. Only outside of that do we call it a change.
 */
export function progress(room: Pick<Room, 'matches'>): 'stronger' | 'weaker' | 'unclear' {
  const { a, b, drawn } = score([room]);
  const n = a + b + drawn;
  const lead = n ? (a + drawn / 2) / n - 0.5 : 0;
  return Math.abs(lead) <= 1 / Math.sqrt(Math.max(1, n)) + 1e-9 ? 'unclear' : lead > 0 ? 'stronger' : 'weaker'; // two standard errors
}
/** Who had forgotten most of what a match needs before it began: fewer than half of the tries, although the exam asks for 80 of 100. */
export const forgot = ({ tries, passed }: NonNullable<League['alone']>): string[] => Object.keys(passed).filter((name) => passed[name]! < tries / 2);
const meetings = (rooms: readonly Room[]): Meeting[] =>
  rooms.flatMap(({ a, b, matches }) => {
    const s = score([{ matches }]);
    const all = s.a + s.b + s.drawn;
    return all ? [{ a, b, won: s.a + s.drawn / 2, matches: all }] : [];
  });

export interface Line {
  name: string;
  won: number;
  drawn: number;
  lost: number;
  /** A win is one point, a draw half a point. */
  points: number;
  matches: number;
}
/** The best first. What counts is the share of the possible points, because a void match is missing for two players only. */
export function table(names: readonly string[], rooms: readonly Room[]): Line[] {
  const share = (l: Line): number => (l.matches ? l.points / l.matches : 0);
  const between = (x: string, y: string): number => {
    const s = [score(rooms.filter((r) => r.a === x && r.b === y)), score(rooms.filter((r) => r.a === y && r.b === x))] as const;
    return s[0].a + s[1].b - s[0].b - s[1].a;
  };
  return names
    .map((name): Line => {
      const [mine, theirs] = [score(rooms.filter((r) => r.a === name)), score(rooms.filter((r) => r.b === name))];
      const [won, lost, drawn] = [mine.a + theirs.b, mine.b + theirs.a, mine.drawn + theirs.drawn];
      return { name, won, drawn, lost, points: won + drawn / 2, matches: won + drawn + lost };
    })
    .sort((x, y) => share(y) - share(x) || between(y.name, x.name)); // equal points: who has won more of their matches against each other
}
/** The strength of everybody in one pool. The beginner has 1000. */
export const leagueStrength = (rooms: readonly Room[], control: readonly Room[]): Map<string, Strength> => strengths(meetings([...rooms, ...control]), BEGINNER);
/**
 * Everybody whose distance to the leader of the table could be chance: closer than the margin of error of that distance.
 * The leader is clearly the best only if this list is empty.
 */
export function closeToLeader(lines: readonly Line[], rooms: readonly Room[]): string[] {
  const [leader, ...others] = lines.map((l) => l.name);
  if (!leader || !others.length) return [];
  const from = strengths(meetings(rooms), leader); // the leader has 1000 here, so every margin is one of the distance to the leader
  return others.filter((name) => 1000 - from.get(name)!.points <= from.get(name)!.giveOrTake);
}
