import { describe, expect, it } from 'vitest';
import { sinCos, tanh } from '../src/sim/det.ts';
import { ACT_SIZE, PARAM_COUNT, actionToTargets } from '../src/sim/policy.ts';
import { TEST_SEEDS, examSeeds, newState, rankWeights, sampleParams, trainingSeed, update } from '../src/train/es.ts';

const cfg = { pairs: 32, sigma: 0.05, learningRate: 0.02, weightDecay: 0, ranking: 'top-half' } as const;

describe('ranking', () => {
  it('top-half: better attempts pull harder, the worse half does nothing', () => {
    const w = rankWeights([5, 1, 9, 3], 'top-half');
    expect(w[2]).toBeGreaterThan(w[0] as number);
    expect(w[0]).toBeGreaterThan(0);
    expect(w[1]).toBe(0);
    expect(w[3]).toBe(0);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });
  it('only the order matters, not the size of the scores', () => {
    expect(rankWeights([5, 1, 9, 3], 'top-half')).toEqual(rankWeights([50, -1000, 1e9, 4], 'top-half'));
  });
  it('equal scores get equal weight', () => {
    expect(new Set(rankWeights([2, 2, 2, 2], 'top-half')).size).toBe(1);
  });
  it('broken scores rank last', () => {
    expect(rankWeights([1, NaN, 2, 3], 'top-half')[1]).toBe(0);
  });
  it('centered weights add up to zero', () => {
    expect(rankWeights([5, 1, 9, 3], 'centered').reduce((a, b) => a + b, 0)).toBeCloseTo(0, 12);
  });
});

describe('samples', () => {
  it('come in opposite pairs that any worker can rebuild', () => {
    const { params } = newState(7);
    const a = sampleParams(params, 0.05, 7, 3, 10);
    const b = sampleParams(params, 0.05, 7, 3, 11);
    expect(a.length).toBe(PARAM_COUNT);
    for (let i = 0; i < 50; i++) expect(((a[i] as number) + (b[i] as number)) / 2).toBeCloseTo(params[i] as number, 12);
    expect(sampleParams(params, 0.05, 7, 3, 10)).toEqual(a);
    expect(sampleParams(params, 0.05, 7, 4, 10)).not.toEqual(a);
  });
  it('training never sees a test seed', () => {
    const tests = new Set([...TEST_SEEDS, ...examSeeds(0), ...examSeeds(50)]);
    for (let g = 0; g < 5000; g++) expect(tests.has(trainingSeed(1, g))).toBe(false);
    expect(new Set([...examSeeds(0), ...examSeeds(1)]).size).toBe(200);
  });
});

describe('update', () => {
  it('counts one generation, keeps the old checkpoint, and climbs a simple hill', () => {
    // Score = closeness of the first ten weights to 1. No physics involved.
    let s = newState(3);
    const first = Float32Array.from(s.params);
    const gap = (p: ArrayLike<number>): number => {
      let d = 0;
      for (let i = 0; i < 10; i++) d += ((p[i] as number) - 1) ** 2;
      return d;
    };
    const before = gap(s.params);
    const start = s;
    for (let g = 0; g < 12; g++) {
      const scores = Array.from({ length: 64 }, (_, k) => -gap(sampleParams(s.params, cfg.sigma, 3, g, k)));
      s = update(s, cfg, 3, scores, []);
    }
    expect(s.generation).toBe(12);
    expect(start.params).toEqual(first);
    expect(gap(s.params)).toBeLessThan(before * 0.9);
  });
});

describe('maths', () => {
  it('matches the built-in functions closely', () => {
    for (let x = -6; x <= 6; x += 0.01) expect(Math.abs(tanh(x) - Math.tanh(x))).toBeLessThan(2e-4);
    for (let x = -1; x <= 1; x += 0.01) {
      expect(sinCos(x)[0]).toBeCloseTo(Math.sin(x), 14);
      expect(sinCos(x)[1]).toBeCloseTo(Math.cos(x), 14);
    }
  });
  it('output 0 is the sitting pose, and left equals right until they are set free', () => {
    const out = new Float64Array(ACT_SIZE);
    actionToTargets(new Float64Array(ACT_SIZE), false, out);
    expect(out[1]).toBeCloseTo((76 * Math.PI) / 180, 12);
    actionToTargets([0.1, 0.2, -0.3, 0.4, 0.5, -0.6, 1, 1, 1, 1, 1], false, out);
    for (let k = 1; k < 6; k++) expect(out[2 * k - 1]).toBe(out[2 * k]);
    actionToTargets([0.1, 0.2, -0.3, 0.4, 0.5, -0.6, 1, 1, 1, 1, 1], true, out);
    expect(out[1]).not.toBe(out[2]);
  });
});
