// Small neural networks that can learn from their mistakes. Written from scratch, no library.
// The sums themselves run in kernel/kernel.ts, a small WebAssembly program, 8 rows at a time.
import { KERNEL } from './kernelBytes.ts';

interface Kernel {
  memory: WebAssembly.Memory;
  forward(w: number, from: number, to: number, blocks: number, inputs: number, outputs: number, squash: number): void;
  slopes(g: number, from: number, err: number, blocks: number, inputs: number, outputs: number): void;
  handBack(w: number, from: number, err: number, back: number, blocks: number, inputs: number, outputs: number, squash: number): void;
}
const WIDE = 8; // rows side by side
const SQUASH = { none: 0, tanh: 1, relu: 2 } as const;

let kernel: Kernel | null = null;
let numbers = new Float32Array(0);
let top = 0; // in numbers, not bytes
let round = 0;

/**
 * Networks work on one shared desk of memory. An algorithm clears it before it starts to learn;
 * networks from before that moment can no longer be used (and say so).
 */
export function clearDesk(): void {
  top = 0;
  round++;
}
function take(count: number): number {
  if (!kernel) {
    const bytes = Uint8Array.from(atob(KERNEL), (c) => c.charCodeAt(0));
    kernel = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as Kernel;
  }
  const at = top;
  top += (count + 3) & ~3; // vectors of 4 start at multiples of 16 bytes
  const missing = top * 4 + 1024 - kernel.memory.buffer.byteLength;
  if (missing > 0) kernel.memory.grow(Math.ceil(missing / 65536));
  if (numbers.buffer !== kernel.memory.buffer) numbers = new Float32Array(kernel.memory.buffer);
  return at;
}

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
  private readonly round = round;
  private readonly w: number;
  private readonly g: number;
  private values: number[] = [];
  private errors: number[] = [];
  private blocks = 0;
  private result = new Float64Array(0);
  private slope = new Float64Array(0);

  constructor(sizes: readonly number[], squash: 'tanh' | 'relu', params: Float64Array) {
    if (params.length !== Net.count(sizes)) throw new Error(`expected ${Net.count(sizes)} weights, got ${params.length}`);
    this.sizes = sizes;
    this.squash = squash;
    this.params = params;
    this.grads = new Float64Array(params.length);
    this.w = take(params.length);
    this.g = take(params.length);
  }
  static count(sizes: readonly number[]): number {
    let n = 0;
    for (let l = 1; l < sizes.length; l++) n += ((sizes[l - 1] as number) + 1) * (sizes[l] as number);
    return n;
  }

  /** `x` holds n rows of inputs. Returns n rows of outputs; the array is reused by the next call. */
  forward(x: Float64Array, n: number): Float64Array {
    if (this.round !== round) throw new Error('this network was made before the desk was cleared');
    const last = this.sizes.length - 1;
    const blocks = Math.ceil(n / WIDE);
    if (blocks > this.blocks) {
      this.blocks = blocks;
      this.values = this.sizes.map((s) => take(s * blocks * WIDE));
      this.errors = this.sizes.map((s) => take(s * blocks * WIDE));
      this.result = new Float64Array((this.sizes[last] as number) * blocks * WIDE);
      this.slope = new Float64Array((this.sizes[0] as number) * blocks * WIDE);
    }
    numbers.set(this.params, this.w);
    spread(x, n, this.sizes[0] as number, this.values[0] as number, blocks);
    let start = this.w;
    for (let l = 1; l <= last; l++) {
      const inputs = this.sizes[l - 1] as number;
      const outputs = this.sizes[l] as number;
      kernel!.forward(4 * start, 4 * this.values[l - 1]!, 4 * this.values[l]!, blocks, inputs, outputs, SQUASH[l < last ? this.squash : 'none']);
      start += (inputs + 1) * outputs;
    }
    collect(this.values[last] as number, n, this.sizes[last] as number, this.result);
    return this.result;
  }

  /** The outputs of the latest forward(). */
  get latest(): Float64Array {
    return this.result;
  }

  /**
   * Which way should every weight move? `dOut` says how the loss changes with every output of the
   * latest forward(). Adds to `grads`, or with `inputOnly` returns how the loss changes with the inputs instead.
   */
  backward(dOut: Float64Array, n: number, inputOnly = false): Float64Array {
    const last = this.sizes.length - 1;
    const blocks = Math.ceil(n / WIDE);
    let end = this.params.length;
    spread(dOut, n, this.sizes[last] as number, this.errors[last] as number, blocks);
    for (let l = last; l >= 1; l--) {
      const inputs = this.sizes[l - 1] as number;
      const outputs = this.sizes[l] as number;
      const start = end - (inputs + 1) * outputs;
      const from = 4 * this.values[l - 1]!;
      const err = 4 * this.errors[l]!;
      if (!inputOnly) kernel!.slopes(4 * (this.g + start), from, err, blocks, inputs, outputs);
      if (l > 1 || inputOnly) kernel!.handBack(4 * (this.w + start), from, err, 4 * this.errors[l - 1]!, blocks, inputs, outputs, SQUASH[l > 1 ? this.squash : 'none']);
      end = start;
    }
    if (!inputOnly) for (let i = 0; i < this.grads.length; i++) this.grads[i]! += numbers[this.g + i]!;
    else collect(this.errors[0] as number, n, this.sizes[0] as number, this.slope);
    return this.slope;
  }
}

/** Rows one after the other -> blocks of 8 rows side by side. Missing rows count as zeros. */
function spread(x: Float64Array, n: number, width: number, to: number, blocks: number): void {
  for (let r = 0; r < blocks * WIDE; r++) {
    let at = to + (r >> 3) * width * WIDE + (r & 7);
    if (r < n) for (let i = r * width; i < (r + 1) * width; i++, at += WIDE) numbers[at] = x[i]!;
    else for (let i = 0; i < width; i++, at += WIDE) numbers[at] = 0;
  }
}
function collect(from: number, n: number, width: number, out: Float64Array): void {
  for (let r = 0; r < n; r++) {
    let at = from + (r >> 3) * width * WIDE + (r & 7);
    for (let i = r * width; i < (r + 1) * width; i++, at += WIDE) out[i] = numbers[at]!;
  }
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
