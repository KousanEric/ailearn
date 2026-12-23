// Six ways to learn the same thing. Everything else is equal: body, brain size, first brain,
// scoring, 64 tries per generation, hours of practice, tests and exam.
import { Rng, mixSeed } from '../sim/det.ts';
import { type RewardWeights, type AttemptResult } from '../sim/chairAttempt.ts';
import { LEVELS } from '../sim/judge.ts';
import { initialParams, neutralNorm } from '../sim/policy.ts';
import { LEVEL1 } from './config.ts';
import { type EsConfig, type EsState, applyWeights, rankWeights } from './es.ts';

export const STRATEGY_IDS = ['steady', 'explorer', 'mistakes', 'elite', 'cooling', 'luck'] as const;
export type StrategyId = (typeof STRATEGY_IDS)[number];

/** What a strategy remembers besides the brain itself. Plain JSON, so it can be saved. */
export interface Memory {
  /** Explorer: what earlier generations did, to recognise something new. */
  archive?: number[][];
  /** Luck: score of the luckiest brain so far. */
  record?: number;
}

export interface Strategy {
  id: StrategyId;
  name: string;
  /** Shown on the page. Must describe what the code below really does. */
  sentence: string;
  es: EsConfig;
  weights: RewardWeights;
  /** Size of the random changes in this generation. */
  sigma(generation: number): number;
  /** False only for the control room: its 64 brains are new random ones, not changes to the current brain. */
  learns: boolean;
}

const base = { es: LEVEL1.es, weights: LEVEL1.weights, learns: true, sigma: () => LEVEL1.es.sigma };
const BIG = 0.15;
const SMALL = 0.03;

export const STRATEGIES: Record<StrategyId, Strategy> = {
  steady: { ...base, id: 'steady', name: 'Steady', sentence: 'Small changes. Follows the better half of its tries.' },
  explorer: { ...base, id: 'explorer', name: 'Explorer', sentence: 'Big changes, with extra credit for doing something new.', sigma: () => BIG },
  mistakes: {
    ...base,
    id: 'mistakes',
    name: 'Learns from mistakes',
    sentence: 'Small changes. Moves towards good tries and away from bad ones.',
    es: { ...LEVEL1.es, ranking: 'centered' },
  },
  elite: { ...base, id: 'elite', name: 'Copies the best', sentence: 'Small changes. Follows only the best 5 of its 64 tries.' },
  cooling: {
    ...base,
    id: 'cooling',
    name: 'Wild, then careful',
    sentence: 'Starts with big changes and makes them smaller over time.',
    sigma: (generation) => {
      let s = BIG;
      for (let g = 0; g < generation && s > SMALL; g++) s *= 0.985; // reaches the smallest size after about 107 generations
      return Math.max(SMALL, s);
    },
  },
  luck: { ...base, id: 'luck', name: 'Pure luck (control)', sentence: 'Does not learn. Tries 64 new random brains and keeps the luckiest.', learns: false },
};

/** Brain number `sample` of the control room. */
export function randomBrain(runSeed: number, generation: number, sample: number): Float32Array {
  return initialParams(new Rng(mixSeed(runSeed, generation, 4, sample)));
}

export function eliteWeights(scores: readonly number[], count: number): number[] {
  const order = scores.map((_, i) => i).sort((a, b) => (value(scores[b]) - value(scores[a]) || a - b));
  const out = new Array<number>(scores.length).fill(0);
  const total = (count * (count + 1)) / 2;
  for (let place = 0; place < count; place++) out[order[place] as number] = (count - place) / total;
  return out;
}
const value = (x: number | undefined): number => (x !== undefined && Number.isFinite(x) ? x : -1e300);

/** What an attempt looked like: how far it tipped, how long the front legs and the feet were up. All 0 to 1. */
export function behaviour(r: AttemptResult): number[] {
  const limit = LEVELS[1].timeLimit;
  return [Math.max(0, Math.min(1, r.maxTiltSin)), r.legsUpTime / limit, r.feetOffTime / limit];
}

/** Average distance to the 10 most similar things done before. */
export function novelty(b: readonly number[], archive: readonly number[][]): number {
  if (archive.length === 0) return 0;
  const distances = archive.map((a) => Math.sqrt(a.reduce((s, x, i) => s + (x - (b[i] as number)) ** 2, 0))).sort((x, y) => x - y);
  const near = distances.slice(0, 10);
  return near.reduce((s, d) => s + d, 0) / near.length;
}

/** One generation of learning, after all 64 results are in. */
export function learn(
  strategy: Strategy,
  state: EsState,
  memory: Memory,
  runSeed: number,
  results: readonly AttemptResult[],
  obsStats: readonly Float64Array[],
): { state: EsState; memory: Memory } {
  const scores = results.map((r) => r.score);
  if (!strategy.learns) {
    const best = scores.reduce((b, s, i) => (value(s) > value(scores[b]) ? i : b), 0);
    const record = memory.record ?? -1e300;
    const better = value(scores[best]) > record;
    return {
      state: {
        ...state,
        generation: state.generation + 1,
        params: better ? randomBrain(runSeed, state.generation, best) : state.params,
        norm: neutralNorm(), // a changing scale would quietly change the brain it kept
      },
      memory: { record: better ? value(scores[best]) : record },
    };
  }
  if (strategy.id === 'explorer') {
    const archive = memory.archive ?? [];
    const seen = results.map(behaviour);
    const byScore = rankWeights(scores, 'top-half');
    const byNovelty = rankWeights(seen.map((b) => novelty(b, archive)), 'top-half');
    const weights = byScore.map((w, i) => (w + (byNovelty[i] as number)) / 2);
    const average = [0, 1, 2].map((k) => seen.reduce((s, b) => s + (b[k] as number), 0) / seen.length);
    return { state: applyWeights(state, strategy.es, runSeed, weights, obsStats), memory: { archive: [...archive, average] } };
  }
  const weights = strategy.id === 'elite' ? eliteWeights(scores, 5) : rankWeights(scores, strategy.es.ranking);
  return { state: applyWeights(state, strategy.es, runSeed, weights, obsStats), memory };
}
