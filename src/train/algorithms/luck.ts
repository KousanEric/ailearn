// The control group. It does not learn: every round it draws 64 new random brains and keeps the luckiest
// one so far. A way of practising that does no better than this has not taught anything.
import { Rng, mixSeed } from '../../sim/det.ts';
import { initialParams } from '../../sim/policy.ts';
import { type Algorithm, type Mind, newMind, practiceSeed } from './common.ts';

interface LuckMind extends Mind {
  record: number;
}
const BRAINS = 64;
const randomBrain = (mind: Mind, runSeed: number, i: number): Float32Array => initialParams(new Rng(mixSeed(runSeed, mind.round, 4, i)), mind.shape);

export const LUCK: Algorithm = {
  id: 'luck',
  start: (runSeed, shape) => ({ ...newMind(runSeed, shape), record: -1e300 }) satisfies LuckMind,
  plan: (mind, runSeed, task) =>
    Array.from({ length: BRAINS }, (_, i) => ({
      ...task,
      params: randomBrain(mind, runSeed, i),
      norm: mind.norm, // never changes here: another scale would quietly change the brain it kept
      kind: { train: { sigma: 0, runSeed, generation: mind.round, seed: practiceSeed(runSeed, mind.round, 0), samples: [0] } },
    })),
  graduate(m) {
    (m as LuckMind).record = -1e300; // points of the old level
  },
  learn(m, runSeed, results) {
    const mind = m as LuckMind;
    results.forEach((r, i) => {
      const score = r.results[0]?.score ?? NaN;
      if (score > mind.record) {
        mind.record = score;
        mind.params = randomBrain(mind, runSeed, i);
      }
    });
    mind.round++;
  },
};
