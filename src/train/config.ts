// All numbers that shape training, in one place. Every change is explained in docs/DECISIONS.md.
import type { RewardWeights } from '../sim/attempt.ts';
import { mixSeed } from '../sim/det.ts';
import { EVENTS, type EventId } from '../sim/events.ts';
import type { LevelId } from '../sim/judge.ts';
import type { EsConfig } from './es.ts';

/** What an AI practises, and what it gets points for. */
export interface Task {
  event: EventId;
  level: LevelId;
  weights: RewardWeights;
  /** Different movements left and right. */
  free: boolean;
}
// alive is 0 on purpose: with 1 point per second, sitting still was worth more than any tip of under 4 seconds (D-049).
const CHAIR: RewardWeights = { alive: 0, lift: 2, balance: 1, feetOff: 2, jerk: 1, effort: 0.2 };
// Most points for getting up together. Very few for just being there: without any, the first clumsy tries cost more
// than they earned, and the quickest way to fail became the best one (D-060).
const BACKS: RewardWeights = { alive: 0.2, light: 1, rise: 2, backs: 0.5, upright: 1, level: 1, slip: 0.3, jerk: 0.3, effort: 0.2 };
const backs = (level: LevelId): Task => ({ event: 'backs', level, weights: BACKS, free: false });
export const TASKS: Record<EventId, Record<LevelId, Task>> = {
  chair: {
    1: { event: 'chair', level: 1, weights: { ...CHAIR, feetOff: 0 }, free: false },
    2: { event: 'chair', level: 2, weights: CHAIR, free: false },
    3: { event: 'chair', level: 3, weights: CHAIR, free: false },
  },
  backs: { 1: backs(1), 2: backs(2), 3: backs(3) },
};

export const ES_SETTINGS: EsConfig = { pairs: 32, sigma: 0.05, learningRate: 0.02, weightDecay: 0.005, ranking: 'top-half' };

/** Fingerprint of the physics and the rules. A brain may only be shown in the world it was trained in. */
export function worldHash(event: EventId, level: LevelId): string {
  return mixSeed(...Array.from(EVENTS[event].rulebook(level), (c) => c.charCodeAt(0))).toString(16).padStart(8, '0');
}
