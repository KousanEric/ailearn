// All numbers that shape training, in one place. Every change is explained in docs/DECISIONS.md.
import type { RewardWeights } from '../sim/chairAttempt.ts';
import { chairModelXml } from '../sim/chairModel.ts';
import { mixSeed } from '../sim/det.ts';
import { LEVELS, RULES } from '../sim/judge.ts';
import type { EsConfig } from './es.ts';

export interface TrainConfig {
  es: EsConfig;
  weights: RewardWeights;
  testEvery: number; // generations between tests
}

export const LEVEL1: TrainConfig = {
  es: { pairs: 32, sigma: 0.05, learningRate: 0.02, weightDecay: 0.005, ranking: 'top-half' },
  // alive is 0 on purpose: with 1 point per second, sitting still was worth more than any tip of under 4 seconds (D-049).
  weights: { alive: 0, lift: 2, balance: 1, feetOff: 0, jerk: 1, effort: 0.2 },
  testEvery: 10,
};

/** Fingerprint of the physics and the rules. A brain may only be shown in the world it was trained in. */
export function worldHash(): string {
  const text = chairModelXml() + JSON.stringify([RULES, LEVELS]);
  return mixSeed(...Array.from(text, (c) => c.charCodeAt(0))).toString(16).padStart(8, '0');
}
