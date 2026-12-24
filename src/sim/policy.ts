// The "brain": observation -> hidden -> hidden -> a few numbers between -1 and 1, tanh everywhere.
import { ACTIONS, JOINTS, SIT_POSE } from './chairModel.ts';
import { type Rng, fillNoise, tanh } from './det.ts';

/** Size of a brain. Within one event it is the same for every way of practising. */
export interface BrainShape {
  /** How many numbers it sees. */
  readonly obs: number;
  /** Cells in each of the two layers in between. */
  readonly hidden: number;
  /** How many numbers it answers, and how many of them are used (always the first ones). */
  readonly act: number;
  readonly moves: number;
  /** Size of the first, untrained movements. 1 if left out. */
  readonly first?: number;
  /** How much PPO and GRPO vary every movement at the beginning, as a share of the full movement. 0.15 if left out. */
  readonly vary?: number;
  /**
   * Senses that stay (almost) still at the first levels and come to life at a later one: how much they count as varying
   * at least, in their own unit. Every sense is divided by how much it has varied so far. Without this, "the next mark is
   * 1 m away" drowned everything else on the first day it meant anything, and whoever could stand forgot it (D-087).
   */
  readonly least?: Readonly<Record<number, number>>;
}
/**
 * The brain for sitting events. Its answers: 6 movements that left and right do together, then 5 differences
 * between left and right (hip, knee, ankle, shoulder, elbow), which nobody has needed yet.
 */
export const SITTING_BRAIN: BrainShape = { obs: 38, hidden: 32, act: 11, moves: 6 };
export const { obs: OBS_SIZE, act: ACT_SIZE } = SITTING_BRAIN;
export const paramCount = ({ obs, hidden, act }: BrainShape): number => (obs + 1) * hidden + (hidden + 1) * hidden + (hidden + 1) * act;
export const PARAM_COUNT = paramCount(SITTING_BRAIN);

const RAD = Math.PI / 180;
/** How far a full left-right difference output moves each side, as a share of the joint's travel. */
const DIFF_SHARE = 0.3;

export function initialParams(rng: Rng, shape = SITTING_BRAIN): Float32Array {
  const { obs, hidden, act, first = 1 } = shape;
  const out = new Float64Array(paramCount(shape));
  fillNoise(out, rng);
  let at = 0;
  for (const [inputs, outputs] of [[obs, hidden], [hidden, hidden], [hidden, act]] as const) {
    const scale = (at + (inputs + 1) * outputs === out.length ? first : 1) / Math.sqrt(inputs);
    for (let o = 0; o < outputs; o++) {
      for (let i = 0; i < inputs; i++) out[at + i] = (out[at + i] ?? 0) * scale;
      out[at + inputs] = 0; // bias
      at += inputs + 1;
    }
  }
  return Float32Array.from(out);
}

/** Mean and spread of every observation, learned from training attempts only. */
export interface ObsNorm {
  mean: Float32Array;
  scale: Float32Array; // 1 / standard deviation
}
export function neutralNorm(obs = OBS_SIZE): ObsNorm {
  return { mean: new Float32Array(obs), scale: new Float32Array(obs).fill(1) };
}

export class Policy {
  private readonly params: Float64Array;
  private readonly norm: ObsNorm;
  private readonly x: Float64Array;
  private readonly h1: Float64Array;
  protected readonly h2: Float64Array;
  /** The outputs before the last squash. */
  protected readonly raw: Float64Array;
  readonly out: Float64Array;

  constructor(params: ArrayLike<number>, norm: ObsNorm, shape = SITTING_BRAIN) {
    if (params.length !== paramCount(shape)) throw new Error(`expected ${paramCount(shape)} weights, got ${params.length}`);
    this.x = new Float64Array(shape.obs);
    this.h1 = new Float64Array(shape.hidden);
    this.h2 = new Float64Array(shape.hidden);
    this.raw = new Float64Array(shape.act);
    this.out = new Float64Array(shape.act);
    this.params = Float64Array.from(params);
    this.norm = norm;
  }

  act(obs: Float64Array): Float64Array {
    for (let i = 0; i < this.x.length; i++) {
      const z = ((obs[i] ?? 0) - (this.norm.mean[i] ?? 0)) * (this.norm.scale[i] ?? 1);
      this.x[i] = z > 5 ? 5 : z < -5 ? -5 : z;
    }
    let at = this.layer(this.x, this.h1, 0, true);
    at = this.layer(this.h1, this.h2, at, true);
    this.layer(this.h2, this.raw, at, false);
    for (let i = 0; i < this.out.length; i++) this.out[i] = tanh(this.raw[i] as number);
    return this.out;
  }

  private layer(x: Float64Array, y: Float64Array, start: number, squash: boolean): number {
    const p = this.params;
    let at = start;
    for (let o = 0; o < y.length; o++) {
      let s = 0;
      for (let i = 0; i < x.length; i++) s += (p[at++] as number) * (x[i] as number);
      s += p[at++] as number;
      y[o] = squash ? tanh(s) : s;
    }
    return at;
  }
}

/**
 * Turn network outputs into 11 joint targets (radians, actuator order).
 * Output 0 means the sitting pose, +1 the joint's upper limit, -1 its lower limit.
 */
export function actionToTargets(a: ArrayLike<number>, free: boolean, out: Float64Array): void {
  for (let k = 0; k < ACTIONS.length; k++) {
    const name = ACTIONS[k] as keyof typeof JOINTS;
    const { min, max } = JOINTS[name];
    const rest = SIT_POSE[name];
    const both = a[k] ?? 0;
    const diff = free && k > 0 ? (a[5 + k] ?? 0) * DIFF_SHARE : 0;
    const angle = (v: number): number => {
      const c = v > 1 ? 1 : v < -1 ? -1 : v;
      return (rest + (c > 0 ? c * (max - rest) : c * (rest - min))) * RAD;
    };
    if (k === 0) out[0] = angle(both);
    else {
      out[2 * k - 1] = angle(both + diff);
      out[2 * k] = angle(both - diff);
    }
  }
}
