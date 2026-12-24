// One AI that has learned the basics and now fights against its own past.
// Nobody can ever have "learned" a duel, because the opponent gets better too. What counts is how many matches it wins
// against its earlier selves, and the strength that all official matches together give (strength.ts).
import type { AttemptResult } from '../sim/attempt.ts';
import { Rng, mixSeed } from '../sim/det.ts';
import type { Algorithm, Mind } from './algorithms/index.ts';
import { duelTask } from './config.ts';
import { type RunJobs, chunk, simHours } from './learner.ts';
import type { Fighter, Job } from './rollouts.ts';
import { type Meeting, pickOpponent, testOpponents } from './strength.ts';

/** Practice between two official tests, in physics steps: one simulated hour. A test is up to 100 matches of 20 seconds. */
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
/** An official test: this brain against up to ten of its earlier selves. */
export interface TestRow {
  type: 'official';
  generation: number;
  simHours: number;
  /** Share of the matches it won. A draw is half a win. */
  winRate: number;
  against: { generation: number; won: number; drawn: number; matches: number }[];
  /** How it lost, and how often. */
  losses: Record<string, number>;
}

const clone = (generation: number, { params, norm }: Fighter): Saved => ({ generation, params: Float32Array.from(params), norm: { mean: Float32Array.from(norm.mean), scale: Float32Array.from(norm.scale) } });

export class Duellist {
  readonly algorithm: Algorithm;
  readonly seed: number;
  private readonly budget: number;
  private s: DuelSnapshot;
  finished = false;

  /** `beginner`: the brain that has never practised. `mind`: what it knows after the basics. */
  constructor(algorithm: Algorithm, seed: number, budget: number, from: DuelSnapshot | { beginner: Fighter; mind: Mind }) {
    this.algorithm = algorithm;
    this.seed = seed;
    this.budget = budget;
    this.s = 'saved' in from ? from : { mind: from.mind, saved: [clone(0, from.beginner)], counters: { matches: 0, simSteps: 0, nextTest: 0 } };
  }
  get snapshot(): DuelSnapshot {
    return this.s;
  }

  /** An official test if it is due, otherwise one round of practice. */
  async advance(run: RunJobs): Promise<PractiseRow | TestRow> {
    return this.s.counters.simSteps >= this.s.counters.nextTest ? this.test(run) : this.practise(run);
  }

  private async practise(run: RunJobs): Promise<PractiseRow> {
    const { algorithm, seed, s } = this;
    const { mind, saved, counters: c } = s;
    const rng = new Rng(mixSeed(seed, mind.round, 37));
    const opponents = Array.from({ length: OPPONENTS }, () => saved[pickOpponent(saved.length, rng)]!);
    const done = await run(algorithm.plan(mind, seed, duelTask(simHours(c.simSteps), opponents)));
    const results = done.flatMap((r) => r.results);
    algorithm.learn(mind, seed, done);
    c.matches += results.length;
    c.simSteps += results.reduce((a, r) => a + r.physicsSteps, 0);
    return { type: 'duels', generation: mind.round, matches: c.matches, simSteps: c.simSteps, ...count(results) };
  }

  private async test(run: RunJobs): Promise<TestRow> {
    const { mind, saved, counters: c } = this.s;
    const chosen = testOpponents(saved.length).map((i) => saved[i]!);
    const task = duelTask(Infinity, []);
    const jobs: Omit<Job, 'id'>[] = chosen.flatMap((opponent) =>
      chunk(Array.from({ length: MATCHES }, (_, i) => MATCH_SEEDS + i), 2).map((seeds) => ({ ...task, params: mind.params, norm: mind.norm, opponents: [opponent], kind: { test: { seeds } } })),
    );
    const results = (await run(jobs)).flatMap((r) => r.results);
    const against = chosen.map(({ generation }, i) => {
      const { won, drawn, of } = count(results.slice(i * MATCHES, (i + 1) * MATCHES));
      return { generation, won, drawn, matches: of };
    });
    const losses: Record<string, number> = {};
    for (const r of results) if (!r.success && r.seconds === 0 && r.failed) losses[r.failed] = (losses[r.failed] ?? 0) + 1;
    const all = against.reduce((a, m) => a + m.matches, 0);
    saved.push(clone(mind.round, mind));
    while (c.nextTest <= c.simSteps) c.nextTest += DUEL_TEST_EVERY;
    this.finished = c.simSteps >= this.budget;
    return { type: 'official', generation: mind.round, simHours: simHours(c.simSteps), winRate: all ? against.reduce((a, m) => a + m.won + m.drawn / 2, 0) / all : 0, against, losses };
  }
}

/** Matches in which the simulation went wrong do not count for anybody. */
function count(results: readonly AttemptResult[]): { won: number; drawn: number; of: number } {
  const good = results.filter((r) => !r.facts['void']);
  return { won: good.filter((r) => r.success).length, drawn: good.filter((r) => r.seconds === 0.5).length, of: good.length };
}

/** All official matches of one AI, for `strengths`. `name` gives a generation its name in the common pool. */
export const meetingsOf = (rows: readonly TestRow[], name: (generation: number) => string): Meeting[] =>
  rows.flatMap((r) => r.against.filter((m) => m.matches > 0 && m.generation !== r.generation).map((m) => ({ a: name(r.generation), b: name(m.generation), won: m.won + m.drawn / 2, matches: m.matches })));
