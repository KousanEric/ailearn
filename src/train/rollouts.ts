// The work a training worker does. The same code runs in browser workers and Node threads.
import type { MainModule } from '@mujoco/mujoco';
import type { AttemptResult, EventSim, RewardWeights } from '../sim/attempt.ts';
import { mixSeed } from '../sim/det.ts';
import { EVENTS, type EventId } from '../sim/events.ts';
import type { LevelId } from '../sim/judge.ts';
import { OBS_SIZE, type ObsNorm, Policy } from '../sim/policy.ts';
import { sampleParams } from './es.ts';
import { type Explore, Explorer, type Trace } from './explore.ts';

export interface Job {
  id: number;
  event: EventId;
  level: LevelId;
  weights: RewardWeights;
  free: boolean;
  params: Float32Array;
  norm: ObsNorm;
  /** Keep the movements, for showing them. */
  record?: boolean;
  /**
   * train: these changed brains, all from the same start (evolution).
   * explore: one brain whose movements are varied; goes on to the next start until `moments` have been lived.
   * test: the unchanged brain on these seeds.
   */
  kind:
    | { explore: { how: Explore; noiseSeed: number; seeds: number[]; moments: number } }
    | { train: { sigma: number; runSeed: number; generation: number; seed: number; samples: number[] } } | { test: { seeds: number[] } };
}
export interface JobResult {
  id: number;
  results: AttemptResult[];
  obsStats: Float64Array[]; // one per training sample
  traces: Trace[]; // one per person and explored attempt
}

export class RolloutWorker {
  private readonly mj: MainModule;
  private readonly worlds = new Map<EventId, EventSim>();

  constructor(mj: MainModule) {
    this.mj = mj;
  }
  /** The world of an event is built when it is needed for the first time. */
  world(id: EventId): EventSim {
    const world = this.worlds.get(id) ?? EVENTS[id].open(this.mj);
    this.worlds.set(id, world);
    return world;
  }

  run(job: Job): JobResult {
    const { level, weights, free, norm, params, record = false } = job;
    const world = this.world(job.event);
    // Everybody in an attempt has the same brain, but sees and does something different.
    const everybody = <T>(make: (who: number) => T): T[] => Array.from({ length: world.people }, (_, who) => make(who));
    const results: AttemptResult[] = [];
    const obsStats: Float64Array[] = [];
    const traces: Trace[] = [];
    if ('train' in job.kind) {
      const { sigma, runSeed, generation, seed, samples } = job.kind.train;
      for (const s of samples) {
        const stats = new Float64Array(2 * OBS_SIZE + 1);
        const policy = new Policy(sampleParams(params, sigma, runSeed, generation, s), norm);
        results.push(world.run(everybody(() => policy), seed, { level, weights, free, record, obsStats: stats }));
        obsStats.push(stats);
      }
    } else if ('explore' in job.kind) {
      const { how, noiseSeed, seeds, moments } = job.kind.explore;
      let lived = 0;
      for (const [i, seed] of seeds.entries()) {
        if (lived >= moments) break;
        const stats = new Float64Array(2 * OBS_SIZE + 1);
        const explorers = everybody((who) => new Explorer(params, norm, how, who ? mixSeed(noiseSeed, i, who) : mixSeed(noiseSeed, i)));
        results.push(world.run(explorers, seed, { level, weights, free, record, obsStats: stats, witnesses: explorers }));
        obsStats.push(stats);
        for (const e of explorers) {
          const trace = e.trace();
          traces.push(trace);
          lived += trace.rewards.length;
        }
      }
    } else {
      const policy = new Policy(params, norm);
      for (const seed of job.kind.test.seeds) {
        results.push(world.run(everybody(() => policy), seed, { level, weights, free, record, stopOnSuccess: true }));
      }
    }
    return { id: job.id, results, obsStats, traces };
  }
}
