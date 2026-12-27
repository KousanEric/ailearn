// The rule of D-120, tried on made-up numbers before the real ones were there.
import { expect, test } from 'vitest';
import { FURTHER_NEEDED, type Tested, blame, comparable, heldBack, howFar, lastHour, passedAfterFirst } from '../src/train/stepUp.ts';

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

const race = (...far: number[]): Tested[] => far.map((x, i) => ({ generation: i, passed: 0, of: 2, median: x, seconds: [x - 0.5, x + 0.5] }));

test('the race: only the last eight tests count, and whoever has learned it already is at the goal', () => {
  const tests = race(...Array.from({ length: 17 }, (_, i) => (i > 8 ? 3 : 100)));
  expect(howFar(tests, 4, 10, null)).toBe(3); // tests 9 to 16 are the hours 2.25 to 4
  expect(howFar(tests, 8, 10, null)).toBe(null); // not there yet
  expect(howFar(race(1, 2, 3), 4, 10, 0.5)).toBe(10);
  expect(howFar(tests.slice(0, 13), 4, 10, 3)).toBe((4 * 3 + 4 * 10) / 8);
  expect([lastHour('mbpo'), lastHour('sac')]).toEqual([4, 8]);
});

test('the race: the start has to be the same, but only the start is repeated', () => {
  const cloud = race(1, 2, 3, 4, 5);
  expect(comparable(race(1, 2, 3), cloud, 3)).toBe(true);
  expect(comparable(race(1, 2, 4), cloud, 3)).toBe(false);
  expect(comparable(race(1, 2), cloud, 3)).toBe(false);
});

test('the race: a yes needs 18 of 25 AIs and all five PPO teams', () => {
  const pairs = (further: number, all = 25) => Array.from({ length: all }, (_, i) => ({ far: { with: 1, without: i < further ? 2 : 1 } }));
  const ppo = (...without: number[]) => without.map((h) => ({ with: 50, without: h }));
  expect(heldBack(pairs(18), ppo(1, 2, 3, 4, 5)).answer).toBe('yes');
  expect(heldBack(pairs(17), ppo(1, 2, 3, 4, 5)).answer).toBe('not shown'); // a tie does not count as further
  expect(heldBack(pairs(25), ppo(1, 2, 3, 4, 50)).answer).toBe('not shown');
  expect(heldBack(pairs(25), ppo(1, 2, 3, 4, Infinity)).answer).toBe('not shown');
  expect(heldBack(pairs(24, 24), ppo(1, 2, 3, 4, 5)).answer).toBe('not finished');
  expect(heldBack(pairs(25), ppo(1, 2, 3, 4)).answer).toBe('not finished');
  expect(heldBack(pairs(17, 24), ppo(1, 2, 3, 4, 5)).answer).toBe('not finished'); // the last one could still make it 18
  expect(heldBack(pairs(11, 24), ppo(1, 2, 3, 4, 5)).answer).toBe('not shown'); // 12 at most: this is how it came out (D-125)
  // What we promise about chance: at least 18 of 25 coins show heads in fewer than 1 of 45 cases.
  const choose = (n: number, k: number): number => (k ? (choose(n - 1, k - 1) * n) / k : 1);
  let p = 0;
  for (let k = FURTHER_NEEDED.atLeast; k <= 25; k++) p += choose(25, k) / 2 ** 25;
  expect(Math.round(1 / p)).toBe(46);
});
