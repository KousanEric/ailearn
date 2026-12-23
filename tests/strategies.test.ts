import { describe, expect, it } from 'vitest';
import type { AttemptResult } from '../src/sim/chairAttempt.ts';
import { OBS_SIZE } from '../src/sim/policy.ts';
import { newState, rankWeights, update } from '../src/train/es.ts';
import { STRATEGIES, STRATEGY_IDS, eliteWeights, learn, novelty, randomBrain } from '../src/train/strategies.ts';

const result = (score: number, extra: Partial<AttemptResult> = {}): AttemptResult =>
  ({ score, maxTiltSin: 0, legsUpTime: 0, feetOffTime: 0, ...extra }) as AttemptResult;
const results = (f: (i: number) => AttemptResult): AttemptResult[] => Array.from({ length: 64 }, (_, i) => f(i));
const stats = [new Float64Array(2 * OBS_SIZE + 1)];

describe('six ways to learn', () => {
  it('differ only in how they learn', () => {
    expect(STRATEGY_IDS.length).toBeGreaterThanOrEqual(5);
    for (const id of STRATEGY_IDS) {
      const s = STRATEGIES[id];
      expect(s.id).toBe(id);
      expect(s.es.pairs).toBe(32);
      expect(s.es.learningRate).toBe(STRATEGIES.steady.es.learningRate);
      expect(s.weights).toEqual(STRATEGIES.steady.weights);
    }
  });
  it('steady is the plain update', () => {
    const r = results((i) => result(i));
    const s = newState(1);
    expect(learn(STRATEGIES.steady, s, {}, 1, r, stats).state).toEqual(update(s, STRATEGIES.steady.es, 1, r.map((x) => x.score), stats));
  });
  it('mistakes gives bad tries a negative weight', () => {
    expect(STRATEGIES.mistakes.es.ranking).toBe('centered');
    expect(rankWeights([1, 2, 3, 4], 'centered')[0]).toBeLessThan(0);
  });
  it('elite listens to five tries only', () => {
    const w = eliteWeights(Array.from({ length: 64 }, (_, i) => i), 5);
    expect(w.filter((x) => x > 0).length).toBe(5);
    expect(w[63]).toBeGreaterThan(w[62] as number);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(eliteWeights([NaN, 1, 2, 3, 4, 5], 5)[0]).toBe(0);
  });
  it('cooling shrinks its changes and then stays small', () => {
    const { sigma } = STRATEGIES.cooling;
    expect(sigma(0)).toBe(0.15);
    expect(sigma(50)).toBeLessThan(sigma(10));
    expect(sigma(400)).toBe(0.03);
  });
  it('explorer is pulled towards something new even when all scores are equal', () => {
    const r = results((i) => result(1, i === 7 ? { maxTiltSin: 0.5, legsUpTime: 5 } : {}));
    const s = newState(1);
    const first = learn(STRATEGIES.explorer, s, {}, 1, r, stats);
    expect(first.memory.archive?.length).toBe(1);
    const second = learn(STRATEGIES.explorer, first.state, first.memory, 1, r, stats);
    expect(second.memory.archive?.length).toBe(2);
    expect(novelty([0.5, 0.36, 0], second.memory.archive ?? [])).toBeGreaterThan(novelty([0, 0, 0], second.memory.archive ?? []));
  });
  it('luck never changes a brain, it only swaps it for a luckier one', () => {
    const s = newState(1);
    const a = learn(STRATEGIES.luck, s, {}, 1, results((i) => result(i === 20 ? 9 : 0)), stats);
    expect(a.state.params).toEqual(randomBrain(1, 0, 20));
    const b = learn(STRATEGIES.luck, a.state, a.memory, 1, results(() => result(5)), stats);
    expect(b.state.params).toEqual(a.state.params);
    expect(b.state.generation).toBe(2);
  });
});
