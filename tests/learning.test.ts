// Slow on purpose: every algorithm has to learn a small task with a known answer, with the real learning code.
import { describe, expect, it } from 'vitest';
import { TASKS } from '../src/train/config.ts';
import { Rng } from '../src/sim/det.ts';
import { OBS_SIZE, Policy, SITTING_BRAIN } from '../src/sim/policy.ts';
import { ALGORITHMS, type AlgorithmId } from '../src/train/algorithms/index.ts';
import { sampleParams } from '../src/train/es.ts';
import { Explorer } from '../src/train/explore.ts';
import type { Job, JobResult } from '../src/train/rollouts.ts';

const { moves: MOVES } = SITTING_BRAIN;

/**
 * A small task with a known answer: at every moment, copy the first six inputs with the six movements.
 * All inputs are 0.6 or -0.6, so every moment is equally hard and praise is not drowned in luck.
 * It uses the real brains, the real exploring and the real learning; only the physics is replaced.
 */
function copyTask(job: Omit<Job, 'id'>, id: number): JobResult {
  const out: JobResult = { id, results: [], obsStats: [], traces: [] };
  const live = (brain: Policy, seed: number): number => {
    const rng = new Rng(seed);
    const obs = new Float64Array(OBS_SIZE);
    const stats = new Float64Array(2 * OBS_SIZE + 1);
    const look = (): void => obs.forEach((_, i) => (obs[i] = rng.uniform() < 0.5 ? -0.6 : 0.6));
    let score = 0;
    look();
    for (let t = 0; t < 5; t++) {
      obs.forEach((x, i) => ((stats[i]! += x), (stats[OBS_SIZE + i]! += x * x)));
      stats[2 * OBS_SIZE]!++;
      const a = brain.act(obs);
      let r = 0;
      for (let k = 0; k < MOVES; k++) r += (0.08 / MOVES) * (1 - (a[k]! - obs[k]!) ** 2);
      if (brain instanceof Explorer) brain.reward(r);
      score += r;
      look();
    }
    if (brain instanceof Explorer) brain.end(obs, false);
    out.results.push({ score, seed } as JobResult['results'][number]);
    out.obsStats.push(stats);
    return score;
  };
  const { params, norm, kind } = job;
  if ('train' in kind) for (const s of kind.train.samples) live(new Policy(sampleParams(params, kind.train.sigma, kind.train.runSeed, kind.train.generation, s), norm), kind.train.seed);
  else if ('explore' in kind) {
    let lived = 0;
    for (const [i, seed] of kind.explore.seeds.entries()) {
      if (lived >= kind.explore.moments) break;
      const e = new Explorer(params, norm, kind.explore.how, kind.explore.noiseSeed + kind.explore.first + i);
      live(e, seed);
      out.traces.push(e.trace());
      lived += 5;
    }
  } else for (const seed of kind.test.seeds) live(new Policy(params, norm), seed);
  return out;
}
const PERFECT = 5 * 0.08;
const tested = (m: { params: Float32Array; norm: Job['norm'] }): number => {
  const seeds = Array.from({ length: 40 }, (_, i) => i + 1);
  const r = copyTask({ event: 'chair', level: 1, weights: {} as Job['weights'], free: false, params: m.params, norm: m.norm, kind: { test: { seeds } } }, 0).results;
  return r.reduce((s, x) => s + x.score, 0) / r.length;
};

describe('every way of learning really learns', () => {
  // SAC only tries things at random for its first 20 rounds.
  const rounds: Record<AlgorithmId, number> = { luck: 20, es: 60, grpo: 40, ppo: 60, td3: 25, sac: 25, mbpo: 25 };
  for (const [id, n] of Object.entries(rounds) as [AlgorithmId, number][]) {
    it(`${id}: ${n} rounds of a task with a known answer`, () => {
      const a = ALGORITHMS[id];
      const mind = a.start(1);
      const go = (m: typeof mind, k: number): void => {
        for (let i = 0; i < k; i++) a.learn(m, 1, a.plan(m, 1, TASKS.chair[1]).map(copyTask));
      };
      go(mind, 1); // from here on the brain sees all inputs in a similar size
      const before = PERFECT - tested(mind);
      go(mind, n - 2);
      const copy = structuredClone(mind);
      go(mind, 1);
      go(copy, 1);
      expect(copy).toEqual(mind); // stored and read back: exactly the same
      const after = PERFECT - tested(mind);
      console.log(`${id}: distance from perfect ${before.toFixed(3)} -> ${after.toFixed(3)}`);
      expect(mind.round).toBe(n);
      if (id !== 'luck') expect(after).toBeLessThan(0.75 * before);
    });
  }
});
