// One AI that has learned the basics and now fights against its own past.
// Nobody can ever have "learned" a duel, because the opponent gets better too. What counts is how many matches it wins
// against its earlier selves, and the strength that all official matches together give (strength.ts).
import type { AttemptResult, How } from '../sim/attempt.ts';
import { BATTLES, type BattleId } from '../sim/battles.ts';
import { Rng, mixSeed } from '../sim/det.ts';
import { EVENTS } from '../sim/events.ts';
import { ALGORITHMS, type Algorithm, type Mind } from './algorithms/index.ts';
import { duelTask } from './config.ts';
import { type RunJobs, chunk, simHours } from './learner.ts';
import { meetOpponents } from './meetOpponents.ts';
import type { Fighter, Job } from './rollouts.ts';
import { type Meeting, pickOpponent, testOpponents } from './strength.ts';

/** Practice between two official tests, in physics steps: one simulated hour. A test is up to 100 matches of 20 seconds, on the log 30. */
export const DUEL_TEST_EVERY = 900_000;
/** Different opponents in one round of practice. */
const OPPONENTS = 8;
/** Matches against every opponent of an official test, half of them from each side. */
export const MATCHES = 10;
/** Starts of official matches. Practice has the top bit set, so the two never overlap. */
const MATCH_SEEDS = 3_000_000;

/** A brain as it was at one moment. Generation 0 has never practised anything. */
export interface Saved extends Fighter {
  generation: number;
}
export interface DuelSnapshot {
  mind: Mind;
  /** Oldest first. The first one is generation 0, the second one is the brain that had just learned the basics. */
  saved: Saved[];
  counters: { matches: number; simSteps: number; nextTest: number };
}
export interface PractiseRow {
  type: 'duels';
  generation: number;
  matches: number;
  simSteps: number;
  /** In this round, against the opponents of this round. */
  won: number;
  drawn: number;
  of: number;
}
/** One official match, as it is written down. The same brains and the same seed give the same match again. */
export interface MatchRow {
  opponent: number; // its generation
  seed: number;
  /** Where this brain began: 0 = A, 1 = B. */
  place: 0 | 1;
  /** 1 won, 0.5 a draw, 0 lost. */
  points: number;
  seconds: number;
  /** How the winner won. */
  how: How | null;
  /** Why this brain lost, and why the other one did. In a draw it can be both. */
  lost: string | null;
  other: string | null;
}
/** An official test: this brain against up to ten of its earlier selves. */
export interface OfficialRow {
  type: 'official';
  generation: number;
  simHours: number;
  /** Matches it has practised. */
  practised: number;
  /** Share of the matches it won. A draw is half a win. */
  winRate: number;
  against: { generation: number; won: number; drawn: number; matches: number }[];
  matches: MatchRow[];
  /** Matches that did not count, because the simulation went wrong. */
  void: number;
}
/** An official match to look at. */
export interface Shown extends MatchRow {
  frames: Float32Array[];
}

/**
 * Generation 0: a brain that has never practised anything. It is the same one for every AI, because untrained brains are
 * not all equally weak (they win between 44% and 57% against each other), and it is the 1000 points of everybody.
 */
export function beginner(event: BattleId = 'duel'): Fighter {
  const { params, norm } = ALGORITHMS.ppo.start(0, EVENTS[event].brain);
  return { params, norm };
}
const clone = (generation: number, { params, norm }: Fighter): Saved => ({ generation, params: Float32Array.from(params), norm: { mean: Float32Array.from(norm.mean), scale: Float32Array.from(norm.scale) } });

export class Duellist {
  readonly algorithm: Algorithm;
  readonly seed: number;
  readonly event: BattleId;
  private readonly budget: number;
  private s: DuelSnapshot;
  finished = false;

  /** `beginner`: generation 0, see beginner(). `mind`: what it knows after the basics. */
  constructor(algorithm: Algorithm, seed: number, budget: number, from: DuelSnapshot | { beginner: Fighter; mind: Mind }, event: BattleId = 'duel') {
    this.event = event;
    this.algorithm = algorithm;
    this.seed = seed;
    this.budget = budget;
    this.s = 'saved' in from ? from : { mind: meetOpponents(from.mind, BATTLES[event].opponentSenses), saved: [clone(0, from.beginner)], counters: { matches: 0, simSteps: 0, nextTest: 0 } };
    // It ends with an official test, never in between.
    this.finished = this.s.counters.simSteps >= budget && this.s.saved.at(-1)!.generation === this.s.mind.round;
  }
  get snapshot(): DuelSnapshot {
    return this.s;
  }

  get testDue(): boolean {
    return this.s.counters.simSteps >= this.s.counters.nextTest;
  }
  /** An official test if it is due, otherwise one round of practice. `show`: keep the movements of two matches. */
  async advance(run: RunJobs, show = false): Promise<{ row: PractiseRow | OfficialRow; shown: Shown[] }> {
    return this.testDue ? this.test(run, show) : { row: await this.practise(run), shown: [] };
  }

  private async practise(run: RunJobs): Promise<PractiseRow> {
    const { algorithm, seed, s } = this;
    const { mind, saved, counters: c } = s;
    const rng = new Rng(mixSeed(seed, mind.round, 37));
    const opponents = Array.from({ length: OPPONENTS }, () => saved[pickOpponent(saved.length, rng)]!);
    const done = await run(algorithm.plan(mind, seed, duelTask(simHours(c.simSteps), opponents, this.event)));
    const results = done.flatMap((r) => r.results);
    algorithm.learn(mind, seed, done);
    c.matches += results.length;
    c.simSteps += results.reduce((a, r) => a + r.physicsSteps, 0);
    return { type: 'duels', generation: mind.round, matches: c.matches, simSteps: c.simSteps, ...count(results) };
  }

  private async test(run: RunJobs, show: boolean): Promise<{ row: OfficialRow; shown: Shown[] }> {
    const { mind, saved, counters: c } = this.s;
    const chosen = testOpponents(saved.length).map((i) => saved[i]!);
    const task = duelTask(Infinity, [], this.event);
    const seeds = Array.from({ length: MATCHES }, (_, i) => MATCH_SEEDS + i);
    // The first match against the beginner and the first one against the newest earlier self can be looked at.
    const jobs: Omit<Job, 'id'>[] = chosen.flatMap((opponent, o) =>
      chunk(seeds, 2).map((two, i) => ({ ...task, params: mind.params, norm: mind.norm, opponents: [opponent], record: show && i === 0 && (o === 0 || o === chosen.length - 1), kind: { test: { seeds: two } } })),
    );
    const results = (await run(jobs)).flatMap((r) => r.results);
    const written = results.map((r, i): MatchRow => {
      const { place, how, other } = r.match!;
      return { opponent: chosen[Math.floor(i / MATCHES)]!.generation, seed: r.seed, place, points: r.seconds, seconds: +r.duration.toFixed(3), how, lost: r.failed, other };
    });
    const against = chosen.map(({ generation }, i) => {
      const { won, drawn, of } = count(results.slice(i * MATCHES, (i + 1) * MATCHES));
      return { generation, won, drawn, matches: of };
    });
    const all = against.reduce((a, m) => a + m.matches, 0);
    saved.push(clone(mind.round, mind));
    while (c.nextTest <= c.simSteps) c.nextTest += DUEL_TEST_EVERY;
    this.finished = c.simSteps >= this.budget;
    const row: OfficialRow = {
      type: 'official',
      generation: mind.round,
      simHours: simHours(c.simSteps),
      practised: c.matches,
      winRate: all ? against.reduce((a, m) => a + m.won + m.drawn / 2, 0) / all : 0,
      against,
      matches: written.filter((_, i) => !results[i]!.facts['void']),
      void: results.length - all,
    };
    return { row, shown: results.flatMap((r, i) => (r.frames.length && i % 2 === 0 ? [{ ...written[i]!, frames: r.frames }] : [])) };
  }
}

/** Matches in which the simulation went wrong do not count for anybody. */
function count(results: readonly AttemptResult[]): { won: number; drawn: number; of: number } {
  const good = results.filter((r) => !r.facts['void']);
  return { won: good.filter((r) => r.success).length, drawn: good.filter((r) => r.seconds === 0.5).length, of: good.length };
}

/** All official matches of one AI, for `strengths`. `name` gives a generation its name in the common pool. */
export const meetingsOf = (rows: readonly Pick<OfficialRow, 'generation' | 'against'>[], name: (generation: number) => string): Meeting[] =>
  rows.flatMap((r) => r.against.filter((m) => m.matches > 0 && m.generation !== r.generation).map((m) => ({ a: name(r.generation), b: name(m.generation), won: m.won + m.drawn / 2, matches: m.matches })));
