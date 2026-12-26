// What all the ways of practising have in common.
import { Rng, mixSeed } from '../../sim/det.ts';
import { type BrainShape, type ObsNorm, SITTING_BRAIN, initialParams, neutralNorm } from '../../sim/policy.ts';
import type { Task } from '../config.ts';
import type { Explore } from '../explore.ts';
import { normFrom } from '../es.ts';
import type { Job, JobResult } from '../rollouts.ts';

/**
 * Everything one AI knows, as plain data: it can be stored and read back, and learning then
 * continues exactly as if nothing had happened.
 */
export interface Mind {
  /** Finished rounds of "practise, then learn". A round is a different amount of practice for each algorithm. */
  round: number;
  shape: BrainShape;
  /** The brain that is tested: the same shape and size for all algorithms. */
  params: Float32Array;
  obsStats: Float64Array;
  norm: ObsNorm;
}

export interface Algorithm {
  id: string;
  start(runSeed: number, shape?: BrainShape): Mind;
  /** What to practise in this round. */
  plan(mind: Mind, runSeed: number, task: Task): Omit<Job, 'id'>[];
  /** How it varies its movements now. Missing for those that vary the whole brain instead. */
  vary?(mind: Mind): Explore;
  /** Learn from the results. Changes `mind`. Runs without a break, so it is done completely or not at all. */
  learn(mind: Mind, runSeed: number, results: readonly JobResult[]): void;
  /**
   * Get ready for the next level, or for the duels. The brain stays; what only made sense under the old rules is forgotten.
   * `same`: there is nothing new to find. It goes on with the movements it has, in the duels or where practice begins like the level below.
   */
  graduate?(mind: Mind, same?: boolean): void;
}

export const actorSizes = ({ obs, hidden, act }: BrainShape, more = 0): number[] => [obs, hidden, hidden, act + more];
/** How much a second of future counts: 0.99 per moment, 50 moments per second. */
export const GAMMA = 0.99;
/** Scores per moment are tiny (at most 0.08). All coaches see them ten times larger, or their own small errors would drown them. */
export const SCALE = 10;

/** AI number k starts with the same brain in every room. */
export function newMind(runSeed: number, shape = SITTING_BRAIN): Mind {
  return { round: 0, shape, params: initialParams(new Rng(mixSeed(runSeed, 0, 3)), shape), obsStats: new Float64Array(2 * shape.obs + 1), norm: neutralNorm(shape.obs) };
}

/** Starting positions for practice have the top bit set; tests use small numbers. They can never overlap. */
export const practiceSeed = (runSeed: number, round: number, i: number): number => (mixSeed(runSeed, round, 1, i) | 0x80000000) >>> 0;

type Brain = Pick<Mind, 'round' | 'params' | 'norm'>;
/** Tries per piece of work. Small pieces keep several threads equally busy. */
const PER_JOB = 2;
/** Practice in groups: the same brain tries every start several times. */
export const inGroups = (brain: Brain, runSeed: number, task: Task, how: Explore, starts: number, tries: number): Omit<Job, 'id'>[] =>
  Array.from({ length: starts * Math.ceil(tries / PER_JOB) }, (_, job) => {
    const s = Math.floor(job / Math.ceil(tries / PER_JOB));
    const first = (job % Math.ceil(tries / PER_JOB)) * PER_JOB;
    const seeds = new Array<number>(Math.min(PER_JOB, tries - first)).fill(practiceSeed(runSeed, brain.round, s));
    return { ...task, params: brain.params, norm: brain.norm, kind: { explore: { how, noiseSeed: mixSeed(runSeed, brain.round, 2, s), first, seeds, moments: Infinity } } };
  });
/** Practice for the notebook: a new start after every try, until this many moments have been lived. */
export const oneByOne = (brain: Brain, runSeed: number, task: Task, how: Explore, moments: number, tries = moments): Omit<Job, 'id'>[] => [
  {
    ...task,
    params: brain.params,
    norm: brain.norm,
    kind: { explore: { how, noiseSeed: mixSeed(runSeed, brain.round, 2), first: 0, seeds: Array.from({ length: tries }, (_, i) => practiceSeed(runSeed, brain.round, i)), moments } },
  },
];

/** Remember the average and spread of everything seen, so all inputs of the brain have a similar size. */
export function noteWhatWasSeen(mind: Mind, results: readonly JobResult[]): void {
  for (const r of results) for (const s of r.obsStats) for (let i = 0; i < s.length; i++) mind.obsStats[i]! += s[i]!;
  mind.norm = normFrom(mind.obsStats, mind.shape.least);
}

/** Exactly what Policy does with its inputs. */
export function normalise(from: Float32Array, row: number, norm: ObsNorm, to: Float64Array, toRow: number): void {
  const width = norm.mean.length;
  for (let i = 0; i < width; i++) {
    const z = (from[row * width + i]! - norm.mean[i]!) * norm.scale[i]!;
    to[toRow * width + i] = z > 5 ? 5 : z < -5 ? -5 : z;
  }
}

export function randomWeights(rng: Rng, sizes: readonly number[], lastScale: number): Float64Array {
  const out: number[] = [];
  for (let l = 1; l < sizes.length; l++) {
    const inputs = sizes[l - 1] as number;
    const reach = (l === sizes.length - 1 ? lastScale : 1) / Math.sqrt(inputs);
    for (let o = 0; o < (sizes[l] as number); o++) {
      for (let i = 0; i < inputs; i++) out.push(rng.range(-reach, reach));
      out.push(0);
    }
  }
  return Float64Array.from(out);
}

export function shuffled(n: number, rng: Rng): Uint32Array {
  const order = Uint32Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng.uniform() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}
