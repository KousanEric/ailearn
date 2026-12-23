// The "brain": observation -> 32 -> 32 -> 11 numbers between -1 and 1, tanh everywhere.
import { ACTIONS, JOINTS, SIT_POSE } from './chairModel.ts';
import { type Rng, fillNoise, tanh } from './det.ts';

export const OBS_SIZE = 38;
export const HIDDEN = 32;
/** 6 symmetric outputs, then 5 left-right differences (hip, knee, ankle, shoulder, elbow). */
export const ACT_SIZE = 11;
export const PARAM_COUNT = (OBS_SIZE + 1) * HIDDEN + (HIDDEN + 1) * HIDDEN + (HIDDEN + 1) * ACT_SIZE;

const RAD = Math.PI / 180;
/** How far a full left-right difference output moves each side, as a share of the joint's travel. */
const DIFF_SHARE = 0.3;

export function initialParams(rng: Rng): Float32Array {
  const out = new Float64Array(PARAM_COUNT);
  fillNoise(out, rng);
  let at = 0;
  for (const [inputs, outputs] of [[OBS_SIZE, HIDDEN], [HIDDEN, HIDDEN], [HIDDEN, ACT_SIZE]] as const) {
    const scale = 1 / Math.sqrt(inputs);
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
export function neutralNorm(): ObsNorm {
  return { mean: new Float32Array(OBS_SIZE), scale: new Float32Array(OBS_SIZE).fill(1) };
}

export class Policy {
  private readonly params: Float64Array;
  private readonly norm: ObsNorm;
  private readonly x = new Float64Array(OBS_SIZE);
  private readonly h1 = new Float64Array(HIDDEN);
  protected readonly h2 = new Float64Array(HIDDEN);
  /** The outputs before the last squash. */
  protected readonly raw = new Float64Array(ACT_SIZE);
  readonly out = new Float64Array(ACT_SIZE);

  constructor(params: ArrayLike<number>, norm: ObsNorm) {
    if (params.length !== PARAM_COUNT) throw new Error(`expected ${PARAM_COUNT} weights, got ${params.length}`);
    this.params = Float64Array.from(params);
    this.norm = norm;
  }

  act(obs: Float64Array): Float64Array {
    for (let i = 0; i < OBS_SIZE; i++) {
      const z = ((obs[i] ?? 0) - (this.norm.mean[i] ?? 0)) * (this.norm.scale[i] ?? 1);
      this.x[i] = z > 5 ? 5 : z < -5 ? -5 : z;
    }
    let at = this.layer(this.x, this.h1, 0, true);
    at = this.layer(this.h1, this.h2, at, true);
    this.layer(this.h2, this.raw, at, false);
    for (let i = 0; i < ACT_SIZE; i++) this.out[i] = tanh(this.raw[i] as number);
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
