// Evolution strategy: try many slightly different brains, move towards the ones that did better.
import { Rng, fillNoise, mixSeed } from '../sim/det.ts';
import { type BrainShape, type ObsNorm, SITTING_BRAIN, initialParams, neutralNorm } from '../sim/policy.ts';

export interface EsConfig {
  pairs: number; // every pair is one random change and its exact opposite
  sigma: number; // size of the random changes
  learningRate: number;
  weightDecay: number;
  /** 'top-half': only the better half pulls. 'centered': the worse half also pushes away. */
  ranking: 'top-half' | 'centered';
}

/** Seeds for training have the top bit set; tests use small numbers. They can never overlap. */
export function trainingSeed(runSeed: number, generation: number): number {
  return (mixSeed(runSeed, generation, 1) | 0x80000000) >>> 0;
}
export const TEST_SEEDS: readonly number[] = Array.from({ length: 20 }, (_, i) => 900001 + i);
/** 100 seeds never used before, for the "learned it" exam. `exam` counts the exams taken so far. */
export function examSeeds(exam: number): number[] {
  return Array.from({ length: 100 }, (_, i) => 1000000 + exam * 100 + i);
}

/** Sample 2p is +noise, sample 2p + 1 is -noise. Any worker can rebuild it from three numbers. */
export function sampleParams(base: Float32Array, sigma: number, runSeed: number, generation: number, sample: number): Float64Array {
  const noise = pairNoise(base.length, runSeed, generation, sample >> 1);
  const sign = sample % 2 === 0 ? sigma : -sigma;
  for (let i = 0; i < noise.length; i++) noise[i] = (base[i] as number) + sign * (noise[i] as number);
  return noise;
}

function pairNoise(size: number, runSeed: number, generation: number, pair: number): Float64Array {
  const noise = new Float64Array(size);
  fillNoise(noise, new Rng(mixSeed(runSeed, generation, 2, pair)));
  return noise;
}

/** Weight of every sample from its place in the ranking. Equal scores share their places. */
export function rankWeights(scores: readonly number[], ranking: EsConfig['ranking']): number[] {
  const n = scores.length;
  const order = scores.map((_, i) => i).sort((a, b) => cmp(scores[b] as number, scores[a] as number) || a - b);
  const byPlace = order.map((_, place) =>
    ranking === 'centered' ? 0.5 - place / (n - 1) : Math.max(0, n / 2 - place),
  );
  const total = byPlace.reduce((s, w) => s + Math.abs(w), 0) || 1;
  const out = new Array<number>(n).fill(0);
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && cmp(scores[order[j + 1] as number] as number, scores[order[i] as number] as number) === 0) j++;
    let share = 0;
    for (let k = i; k <= j; k++) share += byPlace[k] as number;
    for (let k = i; k <= j; k++) out[order[k] as number] = share / (j - i + 1) / total;
    i = j + 1;
  }
  return out;
}

/** Broken numbers rank last. */
function cmp(a: number, b: number): number {
  const x = Number.isFinite(a) ? a : -Infinity;
  const y = Number.isFinite(b) ? b : -Infinity;
  return x === y ? 0 : x < y ? -1 : 1;
}

/** Everything needed to continue training exactly where it stopped. */
export interface EsState {
  generation: number;
  params: Float32Array;
  adamM: Float32Array;
  adamV: Float32Array;
  obsStats: Float64Array; // sums over all training attempts so far
  norm: ObsNorm;
}

export function newState(runSeed: number, shape = SITTING_BRAIN): EsState {
  const params = initialParams(new Rng(mixSeed(runSeed, 0, 3)), shape);
  return {
    generation: 0,
    params,
    adamM: new Float32Array(params.length),
    adamV: new Float32Array(params.length),
    obsStats: new Float64Array(2 * shape.obs + 1),
    norm: neutralNorm(shape.obs),
  };
}

/** One parameter update. Returns a new state; the old one stays valid as a checkpoint. */
export function update(state: EsState, cfg: EsConfig, runSeed: number, scores: readonly number[], obsStats: readonly Float64Array[], least?: BrainShape['least']): EsState {
  return applyWeights(state, cfg, runSeed, rankWeights(scores, cfg.ranking), obsStats, least);
}

/** The same update for any way of deciding how much each sample counts. */
export function applyWeights(state: EsState, cfg: EsConfig, runSeed: number, weights: readonly number[], obsStats: readonly Float64Array[], least?: BrainShape['least']): EsState {
  const size = state.params.length;
  const step = new Float64Array(size);
  for (let p = 0; p < cfg.pairs; p++) {
    const w = (weights[2 * p] as number) - (weights[2 * p + 1] as number);
    if (w === 0) continue;
    const noise = pairNoise(size, runSeed, state.generation, p);
    for (let i = 0; i < step.length; i++) step[i] = (step[i] as number) + w * (noise[i] as number);
  }
  const t = state.generation + 1;
  const b1 = 0.9;
  const b2 = 0.999;
  let c1 = 1;
  let c2 = 1;
  for (let i = 0; i < t && (c1 > 1e-12 || c2 > 1e-12); i++) {
    c1 *= b1;
    c2 *= b2;
  }
  const params = new Float32Array(size);
  const adamM = new Float32Array(size);
  const adamV = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const old = state.params[i] as number;
    const g = step[i] as number;
    const m = b1 * (state.adamM[i] as number) + (1 - b1) * g;
    const v = b2 * (state.adamV[i] as number) + (1 - b2) * g * g;
    adamM[i] = m;
    adamV[i] = v;
    params[i] = old * (1 - cfg.weightDecay * cfg.learningRate) + (cfg.learningRate * (m / (1 - c1))) / (Math.sqrt(v / (1 - c2)) + 1e-8);
  }
  const sums = Float64Array.from(state.obsStats);
  for (const s of obsStats) for (let i = 0; i < sums.length; i++) sums[i] = (sums[i] as number) + (s[i] as number);
  return { generation: t, params, adamM, adamV, obsStats: sums, norm: normFrom(sums, least) };
}

/** `least`: see BrainShape. */
export function normFrom(sums: Float64Array, least: BrainShape['least'] = {}): ObsNorm {
  const obs = (sums.length - 1) / 2;
  const n = sums[2 * obs] as number;
  const norm = neutralNorm(obs);
  if (n < 1) return norm;
  for (let i = 0; i < obs; i++) {
    const mean = (sums[i] as number) / n;
    const variance = Math.max(0, (sums[obs + i] as number) / n - mean * mean);
    norm.mean[i] = mean;
    norm.scale[i] = Math.min(1 / Math.sqrt(variance + 1e-4), 1 / (least[i] ?? 0));
  }
  return norm;
}
