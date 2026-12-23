import type { Algorithm } from './common.ts';
import { ES } from './evolution.ts';
import { LUCK } from './luck.ts';
import { SAC } from './notebook.ts';
import { GRPO, PPO } from './twins.ts';

/** In room order: from "no learning" to "the most help while learning". */
export const ALGORITHM_IDS = ['luck', 'es', 'grpo', 'ppo', 'sac'] as const;
export type AlgorithmId = (typeof ALGORITHM_IDS)[number];
export const ALGORITHMS: Record<AlgorithmId, Algorithm> = { luck: LUCK, es: ES, grpo: GRPO, ppo: PPO, sac: SAC };
export type { Algorithm, Mind } from './common.ts';
