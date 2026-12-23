// Small neural networks that can learn from their mistakes. Written from scratch, no library.
import { tanh } from '../sim/det.ts';

/**
 * Layers of "multiply, add, squash". The last layer is not squashed.
 * Weights are stored output by output (all inputs, then the bias), the same order as Policy uses,
 * so the trained actor can be tested without converting anything.
 */
export class Net {
  readonly sizes: readonly number[];
  readonly params: Float64Array;
  /** d(loss)/d(weight), added up by backward(). */
  readonly grads: Float64Array;
  private readonly squash: 'tanh' | 'relu';
  private values: Float64Array[] = [];
  private errors: Float64Array[] = [];
  private rows = 0;

  constructor(sizes: readonly number[], squash: 'tanh' | 'relu', params: Float64Array) {
    if (params.length !== Net.count(sizes)) throw new Error(`expected ${Net.count(sizes)} weights, got ${params.length}`);
    this.sizes = sizes;
    this.squash = squash;
    this.params = params;
    this.grads = new Float64Array(params.length);
  }
  static count(sizes: readonly number[]): number {
    let n = 0;
    for (let l = 1; l < sizes.length; l++) n += ((sizes[l - 1] as number) + 1) * (sizes[l] as number);
    return n;
  }

  /**
   * `x` holds n rows of inputs. Returns n rows of outputs; the array is reused by the next call.
   * Four rows are computed side by side, about three times faster than one by one. Missing rows count as zeros.
   */
  forward(x: Float64Array, n: number): Float64Array {
    const last = this.sizes.length - 1;
    const rows = (n + 3) & ~3;
    if (rows > this.rows) {
      this.rows = rows;
      this.values = this.sizes.map((s) => new Float64Array(s * rows));
      this.errors = this.sizes.map((s) => new Float64Array(s * rows));
    }
    pad(x, this.values[0] as Float64Array, n * (this.sizes[0] as number), rows * (this.sizes[0] as number));
    const p = this.params;
    let start = 0;
    for (let l = 1; l <= last; l++) {
      const inputs = this.sizes[l - 1] as number;
      const outputs = this.sizes[l] as number;
      const from = this.values[l - 1] as Float64Array;
      const to = this.values[l] as Float64Array;
      for (let b = 0; b < rows; b += 4) {
        const r0 = b * inputs;
        const r1 = r0 + inputs;
        const r2 = r1 + inputs;
        const r3 = r2 + inputs;
        let at = start;
        for (let o = 0; o < outputs; o++, at += inputs + 1) {
          const bias = p[at + inputs]!;
          let s0 = bias;
          let s1 = bias;
          let s2 = bias;
          let s3 = bias;
          for (let i = 0; i < inputs; i++) {
            const w = p[at + i]!;
            s0 += w * from[r0 + i]!;
            s1 += w * from[r1 + i]!;
            s2 += w * from[r2 + i]!;
            s3 += w * from[r3 + i]!;
          }
          const t = b * outputs + o;
          to[t] = s0;
          to[t + outputs] = s1;
          to[t + 2 * outputs] = s2;
          to[t + 3 * outputs] = s3;
        }
      }
      const m = rows * outputs;
      if (l < last) {
        if (this.squash === 'tanh') for (let i = 0; i < m; i++) to[i] = tanh(to[i]!);
        else for (let i = 0; i < m; i++) if (!(to[i]! > 0)) to[i] = 0;
      }
      start += (inputs + 1) * outputs;
    }
    return this.values[last] as Float64Array;
  }

  /** The outputs of the latest forward(). */
  get latest(): Float64Array {
    return this.values[this.sizes.length - 1] as Float64Array;
  }

  /**
   * Which way should every weight move? `dOut` says how the loss changes with every output of the
   * latest forward(). Adds to `grads`, or with `inputOnly` returns how the loss changes with the inputs instead.
   */
  backward(dOut: Float64Array, n: number, inputOnly = false): Float64Array {
    const last = this.sizes.length - 1;
    const rows = (n + 3) & ~3;
    const p = this.params;
    const g = this.grads;
    const width = this.sizes[last] as number;
    let end = p.length;
    let err = this.errors[last] as Float64Array;
    pad(dOut, err, n * width, rows * width);
    for (let l = last; l >= 1; l--) {
      const inputs = this.sizes[l - 1] as number;
      const outputs = this.sizes[l] as number;
      const start = end - (inputs + 1) * outputs;
      const from = this.values[l - 1] as Float64Array;
      const back = this.errors[l - 1] as Float64Array;
      back.fill(0, 0, rows * inputs);
      for (let b = 0; b < rows; b += 4) {
        const r0 = b * inputs;
        const r1 = r0 + inputs;
        const r2 = r1 + inputs;
        const r3 = r2 + inputs;
        let at = start;
        for (let o = 0; o < outputs; o++, at += inputs + 1) {
          const t = b * outputs + o;
          const e0 = err[t]!;
          const e1 = err[t + outputs]!;
          const e2 = err[t + 2 * outputs]!;
          const e3 = err[t + 3 * outputs]!;
          if (e0 === 0 && e1 === 0 && e2 === 0 && e3 === 0) continue;
          if (!inputOnly) {
            for (let i = 0; i < inputs; i++) g[at + i]! += e0 * from[r0 + i]! + e1 * from[r1 + i]! + e2 * from[r2 + i]! + e3 * from[r3 + i]!;
            g[at + inputs]! += e0 + e1 + e2 + e3;
          }
          if (l === 1 && !inputOnly) continue; // nobody asks what lies before the first layer
          for (let i = 0; i < inputs; i++) {
            const w = p[at + i]!;
            back[r0 + i]! += e0 * w;
            back[r1 + i]! += e1 * w;
            back[r2 + i]! += e2 * w;
            back[r3 + i]! += e3 * w;
          }
        }
      }
      if (l > 1) {
        // The slope of the squashing function of the layer below.
        const m = rows * inputs;
        if (this.squash === 'tanh') for (let i = 0; i < m; i++) back[i]! *= 1 - from[i]! * from[i]!;
        else for (let i = 0; i < m; i++) if (from[i] === 0) back[i] = 0;
      }
      err = back;
      end = start;
    }
    return err;
  }
}

function pad(from: Float64Array, to: Float64Array, used: number, all: number): void {
  for (let i = 0; i < used; i++) to[i] = from[i]!;
  for (let i = used; i < all; i++) to[i] = 0;
}

/** Adam: steps of a steady size, whatever the size of the slopes. Plain arrays, so it can be saved. */
export interface AdamState {
  m: Float64Array;
  v: Float64Array;
  t: number;
}
export const adamState = (n: number): AdamState => ({ m: new Float64Array(n), v: new Float64Array(n), t: 0 });

/** Moves the weights against the slopes and clears the slopes. `maxNorm` limits one step's total slope. */
export function adamStep(params: Float64Array, grads: Float64Array, s: AdamState, rate: number, maxNorm = Infinity): void {
  let sum = 0;
  for (let i = 0; i < grads.length; i++) sum += grads[i]! * grads[i]!;
  const norm = Math.sqrt(sum);
  if (!Number.isFinite(norm)) {
    grads.fill(0); // one broken number must not wipe out the brain
    return;
  }
  const shrink = norm > maxNorm ? maxNorm / norm : 1;
  s.t++;
  let c1 = 1;
  let c2 = 1;
  for (let i = 0; i < Math.min(s.t, 20000); i++) {
    c1 *= 0.9;
    c2 *= 0.999;
    if (c2 < 1e-12) break;
  }
  const step = (rate * Math.sqrt(1 - c2)) / (1 - c1);
  for (let i = 0; i < params.length; i++) {
    const g = grads[i]! * shrink;
    const m = (s.m[i] = 0.9 * s.m[i]! + 0.1 * g);
    const v = (s.v[i] = 0.999 * s.v[i]! + 0.001 * g * g);
    params[i]! -= (step * m) / (Math.sqrt(v) + 1e-8);
    grads[i] = 0;
  }
}
