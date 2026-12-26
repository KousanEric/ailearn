// What is known about one AI that fights against its own past, built only from the matches its trainer really wrote down.
import type { How } from '../sim/attempt.ts';
import type { BattleId } from '../sim/battles.ts';
import type { AlgorithmId } from './algorithms/index.ts';
import { type OfficialRow, type PractiseRow, meetingsOf } from './duellist.ts';
import { simHours } from './learner.ts';
import { type Strength, strengths } from './strength.ts';

/** An official test without its single matches. */
export interface DuelTest {
  generation: number;
  simHours: number;
  winRate: number;
  against: OfficialRow['against'];
  /** Its victories, by how they were won. */
  wins: Record<How, number>;
}
/** Something that happened for the first time in an official match. */
export interface First {
  /** The first two in the hopping duel, the last two on the log. */
  kind: 'knocked-beginner' | 'dodged' | 'beat-beginner' | 'stopped';
  generation: number;
  opponent: number;
  /** The same two brains, the same seed and the same places give the same match again. */
  seed: number;
  place: 0 | 1;
}
export interface DuelAi {
  name: string; // "<strategy>-s<number>-duel"
  event: BattleId;
  strategy: AlgorithmId;
  number: number;
  world: string;
  /** Its matches are a draw after so many seconds. */
  matchTime: number;
  /** Where it is right now, between two tests. */
  generation: number;
  practised: number;
  hours: number;
  budgetHours: number;
  finished: boolean;
  tests: DuelTest[];
  firsts: First[];
}

/** What the page with the matches asks for. */
export interface DuelStatus {
  /** Seconds since any trainer wrote anything. */
  secondsSinceUpdate: number;
  ais: DuelAi[];
}

type Row = PractiseRow | OfficialRow;
export function duelAi(id: Pick<DuelAi, 'name' | 'event' | 'strategy' | 'number' | 'world' | 'matchTime' | 'budgetHours'>, rows: readonly Row[], now?: PractiseRow): DuelAi {
  const official = rows.filter((r) => r.type === 'official');
  const last = official.at(-1);
  const ahead = now && last && now.generation > last.generation ? now : null;
  const hours = ahead ? simHours(ahead.simSteps) : (last?.simHours ?? 0);
  return {
    ...id,
    generation: ahead?.generation ?? last?.generation ?? 0,
    practised: ahead?.matches ?? last?.practised ?? 0,
    hours,
    finished: !!last && last.simHours >= id.budgetHours - 1e-9,
    tests: official.map(({ generation, simHours: h, winRate, against, matches }) => {
      const wins: DuelTest['wins'] = { knocked: 0, dodged: 0, stopped: 0, alone: 0 };
      for (const m of matches) if (m.points === 1 && m.how) wins[m.how]++;
      return { generation, simHours: h, winRate, against, wins };
    }),
    firsts: firsts(official, id.event),
  };
}

function firsts(rows: readonly OfficialRow[], event: BattleId): First[] {
  const out: First[] = [];
  const add = (kind: First['kind'], r: OfficialRow, m: OfficialRow['matches'][number] | undefined): void => {
    if (m && !out.some((f) => f.kind === kind)) out.push({ kind, generation: r.generation, opponent: m.opponent, seed: m.seed, place: m.place });
  };
  for (const r of rows) {
    const won = r.matches.filter((m) => m.points === 1);
    if (event === 'duel') {
      add('knocked-beginner', r, won.find((m) => m.opponent === 0 && m.how === 'knocked'));
      add('dodged', r, won.find((m) => m.how === 'dodged'));
    } else {
      add('beat-beginner', r, won.find((m) => m.opponent === 0));
      add('stopped', r, won.find((m) => m.how === 'stopped'));
    }
  }
  return out;
}

/** The strength of every tested generation. All official matches of this AI count, the later ones too. Generation 0 has 1000. */
export function strengthOf(ai: Pick<DuelAi, 'tests'>): Map<number, Strength> {
  const all = strengths(meetingsOf(ai.tests, String), '0');
  return new Map([...all].map(([name, s]) => [Number(name), s]));
}

/** What share of its official matches one generation has won against another, a draw being half a win. null: they never met. */
export function shareAgainst(ai: Pick<DuelAi, 'tests'>, a: number, b: number): { share: number; matches: number } | null {
  let [won, matches] = [0, 0];
  for (const t of ai.tests)
    for (const m of t.against) {
      if (t.generation === m.generation) continue;
      const points = m.won + m.drawn / 2;
      if (t.generation === a && m.generation === b) [won, matches] = [won + points, matches + m.matches];
      if (t.generation === b && m.generation === a) [won, matches] = [won + m.matches - points, matches + m.matches];
    }
  return matches ? { share: won / matches, matches } : null;
}
/** Three generations of which each beats the next one and the last one beats the first, at least 8 of 10 times. Among equals, luck alone does that to one group of three in 6000. */
export function circles(ai: Pick<DuelAi, 'tests'>, enough = 0.8): [number, number, number][] {
  const all = [0, ...ai.tests.map((t) => t.generation)];
  const beats = (a: number, b: number): boolean => (shareAgainst(ai, a, b)?.share ?? 0) >= enough;
  const out: [number, number, number][] = [];
  for (const a of all) for (const b of all) if (b > a && beats(a, b)) for (const c of all) if (c > a && c !== b && beats(b, c) && beats(c, a)) out.push([a, b, c]);
  return out;
}
