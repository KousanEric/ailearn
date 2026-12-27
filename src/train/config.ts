// All numbers that shape training, in one place. Every change is explained in docs/DECISIONS.md.
import { MATCH_TIME, type RewardWeights } from '../sim/attempt.ts';
import { mixSeed } from '../sim/det.ts';
import { EVENTS, type EventId } from '../sim/events.ts';
import type { LevelId, PerLevel } from '../sim/judge.ts';
import type { BattleId } from '../sim/battles.ts';
import type { DuelWeights } from '../sim/duelAttempt.ts';
import type { RollDuelWeights } from '../sim/rollDuel.ts';
import type { EsConfig } from './es.ts';
import type { Fighter } from './rollouts.ts';

/** What an AI practises, and what it gets points for. */
export interface Task {
  event: EventId;
  level: LevelId;
  weights: RewardWeights;
  /** Different movements left and right. */
  free: boolean;
  /**
   * Practice begins with a sling that carries part of the weight. As soon as a round of practice (or several, until
   * there are 16 tries) reaches `enough` of the goal on average, it carries a little less, down to nothing.
   * Tests are always without it. Only for something new: whoever goes back into a sling forgets what it can do without (D-122).
   */
  sling?: { first: number; less: number; enough: number };
  /** Share of the weight that the sling carries in this round of practice. */
  help?: number;
  /**
   * Or practice begins exactly like the level below, and comes closer to this one by one of so many steps, by the rule of
   * the sling. For whoever knows it already and only has to get better at it (D-113).
   */
  ramp?: { steps: number; enough: number };
  /** How much of the way to this level is still missing in this round of practice. 1: like the level below. 0: like the test. */
  easier?: number;
  /** This level only puts together what has been learned already. Nobody has to try out wide variations again. */
  known?: boolean;
  /** In a duel: earlier brains to practise against in this round, and after how many seconds a match is a draw. */
  opponents?: readonly Fighter[];
  matchTime?: number;
}
// alive is 0 on purpose: with 1 point per second, sitting still was worth more than any tip of under 4 seconds (D-049).
const CHAIR: RewardWeights = { alive: 0, lift: 2, balance: 1, feetOff: 2, jerk: 1, effort: 0.2 };
// Most points for getting up together. Very few for just being there: without any, the first clumsy tries cost more
// than they earned, and the quickest way to fail became the best one (D-060).
const BACKS: RewardWeights = { alive: 0.2, light: 1, rise: 2, backs: 0.5, upright: 1, level: 1, slip: 0.3, jerk: 0.3, effort: 0.2 };
const backs = (level: LevelId): Task => ({ event: 'backs', level, weights: BACKS, free: false });
// Most points for the right speed and for stepping in time. A step has to be a real step, so lifting the feet counts too.
const RACE: RewardWeights = { alive: 0.5, upright: 0.5, rhythm: 1, step: 1, speed: 2, straight: 0.5, together: 1, slip: 2, jerk: 0.2, effort: 0.2 };
// On the spot, the right speed is no speed: standing still must not be worth more than stepping (the lesson of D-049).
const STEPS: RewardWeights = { ...RACE, speed: 0.5, rhythm: 2, step: 2 };
const race = (level: LevelId): Task => ({ event: 'race', level, weights: level === 2 ? STEPS : RACE, free: true, sling: { first: 0.6, less: 0.05, enough: 0.75 } });
// Hopping. First only standing, then most points for being in the air, then for getting closer to the marks. These are
// only kept by somebody who is still up half a second after landing on the mark, or diving at it would pay (D-096).
const HOP: RewardWeights = { alive: 0.2, upright: 0.5, spot: 0.5, air: 1, near: 5, mark: 3, slip: 2, jerk: 0.2, effort: 0.2 };
// Level 4 is level 3 with pushes, nothing new to find. With a sling there, SAC and TD3 forgot how to hop (D-122).
const hop = (level: LevelId, change: RewardWeights = {}): Task => ({ event: 'duel', level, weights: { ...HOP, ...change }, free: true, ...(level < 4 && { sling: { first: 0.6, less: 0.05, enough: 0.75 } }) });
// On the log. Staying above its highest line is worth as much as standing upright. In level 4 the motor of the log gets
// faster and faster during practice, from a quarter of the speed in the test (2 of 8 rad/s) to all of it.
const ROLL: RewardWeights = { alive: 0.5, upright: 1, top: 1, tread: 0, jerk: 0.2, effort: 0.2 };
const roll = (level: LevelId, change: RewardWeights = {}): Task => ({ event: 'roll', level, weights: { ...ROLL, ...change }, free: true, sling: { first: level === 4 ? 0.75 : 0.6, less: 0.05, enough: 0.75 } });
// Three people and a dummy. `carry` is for a dummy that lies calmly on the arms of two or more, `hold` for a catch as the
// rules demand it. `swing` pays once for every bit of upward speed that nobody had reached before in this attempt, and
// `flight` for every bit of height without hands, up to the height that is asked for and not more.
// `land` pays when the dummy comes down again where it was let go. Without it a crooked toss was worth as much as a
// straight one, and practice made them higher but not straighter (D-119). It is only named in level 3, so the settings of
// the other levels stay the same to the letter, and whoever has learned them can go on.
const TOSS: RewardWeights = { alive: 0.2, stand: 0.5, carry: 1, hold: 3, swing: 0, flight: 0, soft: 0.05, jerk: 0.2, effort: 0.2 };
const BOTH: RewardWeights = { carry: 0.5, swing: 2, flight: 8 };
// Only level 1 has a sling, to learn to stand. It carries the dummy too, so in level 2 the dummy came down no faster than in
// level 1 without it, and the team forgot how to stand alone (D-113). A higher drop and a heavier dummy come step by step.
const HARDER = { ramp: { steps: 10, enough: 0.75 } };
const toss = (level: LevelId, change: RewardWeights = {}, start: Pick<Task, 'sling' | 'ramp'> = {}): Task => ({ event: 'toss', level, weights: { ...TOSS, ...change }, free: true, ...start });
export const TASKS: Record<EventId, PerLevel<Task>> = {
  chair: {
    1: { event: 'chair', level: 1, weights: { ...CHAIR, feetOff: 0 }, free: false },
    2: { event: 'chair', level: 2, weights: CHAIR, free: false },
    3: { event: 'chair', level: 3, weights: CHAIR, free: false },
  },
  backs: { 1: backs(1), 2: backs(2), 3: backs(3) },
  race: { 1: race(1), 2: race(2), 3: race(3), 4: race(4), 5: race(5) },
  roll: { 1: roll(1), 2: roll(2, { tread: 2 }), 3: roll(3), 4: roll(4), 5: { event: 'roll', level: 5, weights: ROLL, free: true, known: true } },
  toss: { 1: toss(1, {}, { sling: { first: 0.6, less: 0.05, enough: 0.75 } }), 2: toss(2, {}, HARDER), 3: toss(3, { carry: 0.2, swing: 3, flight: 5, land: 5 }), 4: toss(4, BOTH), 5: toss(5, BOTH, HARDER) },
  duel: { 1: hop(1, { alive: 0.5, upright: 1 }), 2: hop(2, { air: 3 }), 3: hop(3, { steady: 0.5 }), 4: hop(4, { steady: 0.5 }) },
};

export const ES_SETTINGS: EsConfig = { pairs: 32, sigma: 0.05, learningRate: 0.02, weightDecay: 0.005, ranking: 'top-half' };

/**
 * Duels. Winning is worth 1, losing -1, a draw -0.5 for both, or waiting would be the safest plan
 * (with -0.1 it still was: D-104). At first there are also a few points for standing upright, getting closer and moving
 * well. They shrink with every hour of duels, and after `guideHours` only the result counts.
 */
export const DUEL = { matchTime: MATCH_TIME, win: 1, draw: 0.5, guide: { upright: 0.02, closer: 0.1, slip: 0.2, jerk: 0.02, effort: 0.02 }, guideHours: 12 } as const;
/** The same on the log, where nobody has to get closer. `top`: the weight above the highest line. */
export const ROLL_DUEL = { matchTime: MATCH_TIME, win: 1, draw: 0.5, guide: { upright: 0.02, top: 0.02, jerk: 0.02, effort: 0.02 }, guideHours: 12 } as const;
export const BATTLE_SETTINGS = { duel: DUEL, roll: ROLL_DUEL } as const satisfies Record<BattleId, object>;
export function duelTask(hours: number, opponents: readonly Fighter[], event: BattleId = 'duel'): Task {
  const { matchTime, win, draw, guide, guideHours } = BATTLE_SETTINGS[event];
  const left = Math.max(0, 1 - hours / guideHours);
  const weights = { win, draw, ...Object.fromEntries(Object.entries(guide).map(([k, x]) => [k, left * x])) } as DuelWeights | RollDuelWeights;
  return { event, level: 4, weights, free: true, opponents, matchTime };
}

/** Fingerprint of the physics and the rules. A brain may only be shown in the world it was trained in. */
export function worldHash(event: EventId, level: LevelId): string {
  return mixSeed(...Array.from(EVENTS[event].rulebook(level), (c) => c.charCodeAt(0))).toString(16).padStart(8, '0');
}
