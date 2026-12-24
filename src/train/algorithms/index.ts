import { TD3 } from './careful.ts';
import type { Algorithm } from './common.ts';
import { ES } from './evolution.ts';
import { MBPO } from './imagination.ts';
import { LUCK } from './luck.ts';
import { SAC } from './notebook.ts';
import { GRPO, PPO } from './twins.ts';

/** In room order: from "no learning" to "the most help while learning". */
export const ALGORITHM_IDS = ['luck', 'es', 'grpo', 'ppo', 'td3', 'sac', 'mbpo'] as const;
export type AlgorithmId = (typeof ALGORITHM_IDS)[number];
export const ALGORITHMS: Record<AlgorithmId, Algorithm> = { luck: LUCK, es: ES, grpo: GRPO, ppo: PPO, td3: TD3, sac: SAC, mbpo: MBPO };
export type { Algorithm, Mind } from './common.ts';
