// All numbers that shape training, in one place. Every change is explained in docs/DECISIONS.md.
import type { RewardWeights } from '../sim/chairAttempt.ts';
import { chairModelXml } from '../sim/chairModel.ts';
import { mixSeed } from '../sim/det.ts';
import { LEVELS, type LevelId, PUSH, RULES } from '../sim/judge.ts';
import type { EsConfig } from './es.ts';

/** What an AI practises, and what it gets points for. */
export interface Task {
  level: LevelId;
  weights: RewardWeights;
  /** Different movements left and right. */
  free: boolean;
}
// alive is 0 on purpose: with 1 point per second, sitting still was worth more than any tip of under 4 seconds (D-049).
const FEET_OFF: RewardWeights = { alive: 0, lift: 2, balance: 1, feetOff: 2, jerk: 1, effort: 0.2 };
export const TASKS: Record<LevelId, Task> = {
  1: { level: 1, weights: { ...FEET_OFF, feetOff: 0 }, free: false },
  2: { level: 2, weights: FEET_OFF, free: false },
  3: { level: 3, weights: FEET_OFF, free: false },
};

export const ES_SETTINGS: EsConfig = { pairs: 32, sigma: 0.05, learningRate: 0.02, weightDecay: 0.005, ranking: 'top-half' };

/** Fingerprint of the physics and the rules. A brain may only be shown in the world it was trained in. */
export function worldHash(level: LevelId): string {
  const text = chairModelXml() + JSON.stringify([RULES, LEVELS[level], LEVELS[level].pushes ? PUSH : null]);
  return mixSeed(...Array.from(text, (c) => c.charCodeAt(0))).toString(16).padStart(8, '0');
}
