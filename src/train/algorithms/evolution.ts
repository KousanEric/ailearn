// ES, evolution strategies (Salimans and others, 2017).
// 64 slightly changed brains each try once from the same start. The brain moves towards the better half.
// It never asks which movement was good, only which whole attempt was.
import { LEVEL1 } from '../config.ts';
import { type EsState, newState, update } from '../es.ts';
import { type Algorithm, type Mind, WEIGHTS, newMind, practiceSeed } from './common.ts';

interface EsMind extends Mind {
  adamM: Float32Array;
  adamV: Float32Array;
}
const { es } = LEVEL1;
const PER_JOB = 4;

export const ES: Algorithm = {
  id: 'es',
  start(runSeed) {
    const { adamM, adamV } = newState(runSeed);
    return { ...newMind(runSeed), adamM, adamV } satisfies EsMind;
  },
  plan(mind, runSeed) {
    const seed = practiceSeed(runSeed, mind.round, 0);
    return Array.from({ length: (2 * es.pairs) / PER_JOB }, (_, j) => ({
      level: 1,
      weights: WEIGHTS,
      free: false,
      params: mind.params,
      norm: mind.norm,
      kind: { train: { sigma: es.sigma, runSeed, generation: mind.round, seed, samples: Array.from({ length: PER_JOB }, (_, i) => j * PER_JOB + i) } },
    }));
  },
  learn(m, runSeed, results) {
    const mind = m as EsMind;
    const state: EsState = { ...mind, generation: mind.round };
    const next = update(state, es, runSeed, results.flatMap((r) => r.results.map((a) => a.score)), results.flatMap((r) => r.obsStats));
    Object.assign(mind, { round: next.generation, params: next.params, adamM: next.adamM, adamV: next.adamV, obsStats: next.obsStats, norm: next.norm });
  },
};
