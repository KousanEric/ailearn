// Trying things out: the brain's own movement, varied a little at every moment.
// Without variation an AI would do the same thing forever and could never find anything better.
import type { Actor, Witness } from '../sim/attempt.ts';
import { Rng, exp, fillNoise, tanh } from '../sim/det.ts';
import { type ObsNorm, Policy, SITTING_BRAIN } from '../sim/policy.ts';

export type Explore =
  /** Add bell-curve noise of this size to every movement. */
  | { kind: 'noise'; sigma: number[] }
  /** The brain itself decides how much to vary. `head`: a row for every movement, one weight for each cell and a bias. */
  | { kind: 'own'; head: Float32Array }
  /** Anything goes: used only for the very first tries, to fill the notebook. */
  | { kind: 'random' };

/** Everything that happened in one attempt, moment by moment (50 per second). */
export interface Trace {
  /** One row more than there are movements: the last row is where it ended. */
  obs: Float32Array;
  actions: Float32Array;
  rewards: Float32Array;
  /** False if only the time was up. */
  failed: boolean;
}

export const LOG_SIGMA_MIN = -4;
export const LOG_SIGMA_MAX = 0.5;
/** Squeeze any number smoothly between the two limits. */
export const limitLogSigma = (raw: number): number => LOG_SIGMA_MIN + 0.5 * (LOG_SIGMA_MAX - LOG_SIGMA_MIN) * (tanh(raw) + 1);

export class Explorer extends Policy implements Actor, Witness {
  private readonly how: Explore;
  private readonly rng: Rng;
  private readonly noise: Float64Array;
  private readonly moved: Float64Array;
  private readonly seen: number[] = [];
  private readonly did: number[] = [];
  private readonly earned: number[] = [];
  private failed = false;

  constructor(params: ArrayLike<number>, norm: ObsNorm, how: Explore, seed: number, shape = SITTING_BRAIN) {
    super(params, norm, shape);
    this.noise = new Float64Array(shape.moves);
    this.moved = new Float64Array(shape.act);
    this.how = how;
    this.rng = new Rng(seed);
  }

  override act(obs: Float64Array): Float64Array {
    for (const x of obs) this.seen.push(x);
    const { how, noise, moved } = this;
    const mean = super.act(obs);
    if (how.kind !== 'random') fillNoise(noise, this.rng);
    for (let k = 0; k < noise.length; k++) {
      let a: number;
      if (how.kind === 'random') a = this.rng.range(-1, 1);
      else if (how.kind === 'noise') a = (mean[k] as number) + (how.sigma[k] as number) * (noise[k] as number);
      else a = tanh((this.raw[k] as number) + exp(limitLogSigma(this.headRow(how.head, k))) * (noise[k] as number));
      this.did.push(a);
      moved[k] = a > 1 ? 1 : a < -1 ? -1 : a; // the body cannot go further than its joints
    }
    return moved;
  }
  private headRow(head: Float32Array, k: number): number {
    const hidden = this.h2.length;
    const at = k * (hidden + 1);
    let s = head[at + hidden] as number;
    for (let i = 0; i < hidden; i++) s += (head[at + i] as number) * (this.h2[i] as number);
    return s;
  }

  reward(value: number): void {
    this.earned.push(value);
  }
  end(obs: Float64Array, failed: boolean): void {
    // After a failure the last situation is never used, and it may contain broken numbers.
    for (const x of obs) this.seen.push(failed ? 0 : x);
    this.failed = failed;
  }
  trace(): Trace {
    return { obs: Float32Array.from(this.seen), actions: Float32Array.from(this.did), rewards: Float32Array.from(this.earned), failed: this.failed };
  }
}
