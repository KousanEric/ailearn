// The rule of D-120, tried on made-up numbers before the real ones were there.
import { expect, test } from 'vitest';
import { type Tested, blame, comparable, passedAfterFirst } from '../src/train/stepUp.ts';

const tests = (...passed: number[]): Tested[] => passed.map((p, i) => ({ generation: 100 + i, passed: p, of: 20, median: p / 2 }));

test('the first test does not count, and neither does anything after the eighth', () => {
  expect(passedAfterFirst(tests(20, 1, 2, 3, 4, 5, 6, 7, 8, 20))).toBe(36);
  expect(passedAfterFirst(tests(20, 1, 2, 3, 4, 5, 6, 7))).toBe(null);
});

test('the repetition has to come out exactly like the training: one different brain or try is too much', () => {
  const cloud = tests(14, 0, 0, 1, 0, 0, 2, 0, 0);
  expect(comparable(tests(14, 0, 0, 1, 0, 0, 2, 0, 0, 5), cloud)).toBe(true); // more tests than needed do no harm
  expect(comparable(tests(14, 0, 0, 1, 0, 0, 2, 0, 1), cloud)).toBe(false);
  expect(comparable(cloud.map((t, i) => (i === 3 ? { ...t, generation: 999 } : t)), cloud)).toBe(false);
  expect(comparable(cloud.map((t, i) => (i === 3 ? { ...t, median: 9 } : t)), cloud)).toBe(false);
  expect(comparable(cloud.slice(0, 5), cloud)).toBe(false);
});

test('a cause needs all five AIs; a tie or an unfinished AI is not enough', () => {
  const five = (pairs: [number | null, number | null][]) => pairs.map(([a, b]) => ({ 'free-empty': a, 'sling-empty': b }));
  expect(blame(five([[90, 0], [80, 3], [1, 0], [50, 49], [20, 0]]), 'free-empty')).toBe('a cause');
  expect(blame(five([[90, 0], [80, 3], [0, 0], [50, 49], [20, 0]]), 'free-empty')).toBe('not shown to be a cause');
  expect(blame(five([[90, 0], [80, 3], [null, 0], [50, 49], [20, 0]]), 'free-empty')).toBe('not finished');
  expect(blame(five([[90, 0], [80, 3], [50, 49], [20, 0]]), 'free-empty')).toBe('not finished');
});
