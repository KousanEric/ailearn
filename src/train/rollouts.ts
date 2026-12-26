// The work a training worker does. The same code runs in browser workers and Node threads.
import type { MainModule } from '@mujoco/mujoco';
import type { AttemptOptions, AttemptResult, EventSim, RewardWeights } from '../sim/attempt.ts';
import { mixSeed } from '../sim/det.ts';
import { BATTLES, type BattleId, isBattle } from '../sim/battles.ts';
import { EVENTS, type EventId } from '../sim/events.ts';
import type { LevelId } from '../sim/judge.ts';
import { type ObsNorm, Policy } from '../sim/policy.ts';
import { sampleParams } from './es.ts';
import { type Explore, Explorer, type Trace } from './explore.ts';

export interface Job {
  id: number;
  event: EventId;
  level: LevelId;
  weights: RewardWeights;
  free: boolean;
  /** Share of the weight that a sling carries, see Task. */
  help?: number;
  /** How much of the way to this level is still missing, see Task. */
  easier?: number;
  params: Float32Array;
  norm: ObsNorm;
  /** A duel: earlier brains to fight against, and the longest a match may last. Every start has its own opponent. */
  opponents?: readonly Fighter[];
  matchTime?: number;
  /** Keep the movements, for showing them. */
  record?: boolean;
  /**
   * train: these changed brains, all from the same start (evolution).
   * explore: one brain whose movements are varied; goes on to the next start until `moments` have been lived.
   *   `first`: which try of its group the first one is. Every try has its own variations.
   * test: the unchanged brain on these seeds.
   */
  kind:
    | { explore: { how: Explore; noiseSeed: number; first: number; seeds: number[]; moments: number } }
    | { train: { sigma: number; runSeed: number; generation: number; seed: number; samples: number[] } } | { test: { seeds: number[] } };
}
/** A brain that fights, but does not learn from it. */
export interface Fighter {
  params: Float32Array;
  norm: ObsNorm;
}
/** Which opponent this start belongs to. Two neighbouring starts have the same one, once from each side. */
export const opponentFor = (seed: number, opponents: number): number => mixSeed(seed >>> 1, 31) % opponents;
export interface JobResult {
  id: number;
  results: AttemptResult[];
  obsStats: Float64Array[]; // one per training sample
  traces: Trace[]; // one per person and explored attempt
}

export class RolloutWorker {
  private readonly mj: MainModule;
  private readonly worlds = new Map<EventId, EventSim>();
  private readonly battles = new Map<BattleId, EventSim>();

  constructor(mj: MainModule) {
    this.mj = mj;
  }
  /** The world of an event is built when it is needed for the first time. */
  world(id: EventId): EventSim {
    const world = this.worlds.get(id) ?? EVENTS[id].open(this.mj);
    this.worlds.set(id, world);
    return world;
  }
  /** The same for matches. */
  private battle(id: EventId): EventSim {
    if (!isBattle(id)) throw new Error(`nobody fights in ${id}`);
    const world = this.battles.get(id) ?? BATTLES[id].open(this.mj);
    this.battles.set(id, world);
    return world;
  }

  run(job: Job): JobResult {
    const { level, weights, free, help = 0, easier = 0, norm, params, record = false } = job;
    const world = job.opponents ? this.battle(job.event) : this.world(job.event);
    const { brain } = world;
    const opponents = job.opponents?.map((o) => new Policy(o.params, o.norm, brain));
    const against = (seed: number): Pick<AttemptOptions, 'opponent' | 'matchTime'> => (opponents ? { opponent: opponents[opponentFor(seed, opponents.length)]!, matchTime: job.matchTime } : {});
    // Everybody in an attempt has the same brain, but sees and does something different.
    const everybody = <T>(make: (who: number) => T): T[] => Array.from({ length: world.people }, (_, who) => make(who));
    const results: AttemptResult[] = [];
    const obsStats: Float64Array[] = [];
    const traces: Trace[] = [];
    if ('train' in job.kind) {
      const { sigma, runSeed, generation, seed, samples } = job.kind.train;
      for (const s of samples) {
        const stats = new Float64Array(2 * brain.obs + 1);
        const policy = new Policy(sampleParams(params, sigma, runSeed, generation, s), norm, brain);
        results.push(world.run(everybody(() => policy), seed, { level, weights, free, help, easier, record, obsStats: stats, ...against(seed) }));
        obsStats.push(stats);
      }
    } else if ('explore' in job.kind) {
      const { how, noiseSeed, first, seeds, moments } = job.kind.explore;
      let lived = 0;
      for (const [i, seed] of seeds.entries()) {
        if (lived >= moments) break;
        const stats = new Float64Array(2 * brain.obs + 1);
        const explorers = everybody((who) => new Explorer(params, norm, how, who ? mixSeed(noiseSeed, first + i, who) : mixSeed(noiseSeed, first + i), brain));
        results.push(world.run(explorers, seed, { level, weights, free, help, easier, record, obsStats: stats, witnesses: explorers, ...against(seed) }));
        obsStats.push(stats);
        for (const e of explorers) {
          const trace = e.trace();
          traces.push(trace);
          lived += trace.rewards.length;
        }
      }
    } else {
      const policy = new Policy(params, norm, brain);
      for (const seed of job.kind.test.seeds) {
        results.push(world.run(everybody(() => policy), seed, { level, weights, free, help, easier, record, stopOnSuccess: true, ...against(seed) }));
      }
    }
    return { id: job.id, results, obsStats, traces };
  }
}
