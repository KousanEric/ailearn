// All numbers that shape training, in one place. Every change is explained in docs/DECISIONS.md.
import type { RewardWeights } from '../sim/chairAttempt.ts';
import type { EsConfig } from './es.ts';

export interface TrainConfig {
  es: EsConfig;
  weights: RewardWeights;
  testEvery: number; // generations between tests
}

export const LEVEL1: TrainConfig = {
  es: { pairs: 32, sigma: 0.05, learningRate: 0.02, weightDecay: 0.005, ranking: 'top-half' },
  weights: { alive: 1, lift: 2, balance: 1, feetOff: 0, jerk: 1, effort: 0.2 },
  testEvery: 10,
};
