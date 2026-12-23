// The work a training worker does. The same code runs in browser workers and Node threads.
import type { MainModule } from '@mujoco/mujoco';
import { type AttemptResult, ChairAttempts, type RewardWeights } from '../sim/chairAttempt.ts';
import { ChairSim } from '../sim/chairSim.ts';
import { LEVELS } from '../sim/judge.ts';
import { OBS_SIZE, type ObsNorm, Policy } from '../sim/policy.ts';
import { sampleParams } from './es.ts';

export interface Job {
  id: number;
  level: 1 | 2;
  weights: RewardWeights;
  free: boolean;
  params: Float32Array;
  norm: ObsNorm;
  /** Keep the movements, for showing them. */
  record?: boolean;
  /** Training: these samples, all from the same start. Test: the unchanged brain on these seeds. */
  kind: { train: { sigma: number; runSeed: number; generation: number; seed: number; samples: number[] } } | { test: { seeds: number[] } };
}
export interface JobResult {
  id: number;
  results: AttemptResult[];
  obsStats: Float64Array[]; // one per training sample
}

export class RolloutWorker {
  private readonly attempts: ChairAttempts;
  readonly sim: ChairSim;

  constructor(mj: MainModule) {
    this.sim = new ChairSim(mj);
    this.attempts = new ChairAttempts(this.sim, (name) => mj.mj_name2id(this.sim.model, mj.mjtObj.mjOBJ_GEOM.value, name));
  }

  run(job: Job): JobResult {
    const { level, weights, free, norm, params, record = false } = job;
    const results: AttemptResult[] = [];
    const obsStats: Float64Array[] = [];
    if ('train' in job.kind) {
      const { sigma, runSeed, generation, seed, samples } = job.kind.train;
      for (const s of samples) {
        const stats = new Float64Array(2 * OBS_SIZE + 1);
        const policy = new Policy(sampleParams(params, sigma, runSeed, generation, s), norm);
        results.push(this.attempts.run(policy, seed, { level: LEVELS[level], weights, free, record, obsStats: stats }));
        obsStats.push(stats);
      }
    } else {
      const policy = new Policy(params, norm);
      for (const seed of job.kind.test.seeds) {
        results.push(this.attempts.run(policy, seed, { level: LEVELS[level], weights, free, record, stopOnSuccess: true }));
      }
    }
    return { id: job.id, results, obsStats };
  }
}
