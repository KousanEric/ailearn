import { describe, expect, test } from 'vitest';
import { Rng } from '../src/sim/det.ts';
import { type Meeting, chance, pickOpponent, strengths, testOpponents } from '../src/train/strength.ts';

const points = (m: Meeting[], id: string, first = 'g0'): number => strengths(m, first).get(id)!.points;

describe('strength from matches', () => {
  test('three wins for every defeat are 191 points more', () => {
    const many = [{ a: 'g1', b: 'g0', won: 75000, matches: 100000 }];
    expect(points(many, 'g0')).toBe(1000);
    expect(points(many, 'g1')).toBeCloseTo(1000 + 400 * Math.log10(3), 1);
    expect(chance(points(many, 'g1'), 1000)).toBeCloseTo(0.75, 4);
  });
  test('it does not matter who is named first, or in which order the matches were played', () => {
    const m = [
      { a: 'g1', b: 'g0', won: 8, matches: 10 },
      { a: 'g2', b: 'g1', won: 6.5, matches: 10 },
      { a: 'g2', b: 'g0', won: 9, matches: 10 },
    ];
    const turned = m.map(({ a, b, won, matches }) => ({ a: b, b: a, won: matches - won, matches })).reverse();
    for (const id of ['g0', 'g1', 'g2']) {
      expect(points(turned, id)).toBeCloseTo(points(m, id), 6);
      expect(strengths(turned, 'g0').get(id)!.giveOrTake).toBeCloseTo(strengths(m, 'g0').get(id)!.giveOrTake, 6);
    }
  });
  test('only draws: equally strong', () => {
    expect(points([{ a: 'g1', b: 'g0', won: 5, matches: 10 }], 'g1')).toBeCloseTo(1000, 9);
  });
  test('undefeated is strong, but not infinitely strong', () => {
    const ten = strengths([{ a: 'g1', b: 'g0', won: 10, matches: 10 }], 'g0').get('g1')!;
    expect(ten.points).toBeGreaterThan(1500);
    expect(ten.points).toBeLessThan(2200);
    expect(ten.giveOrTake).toBeGreaterThan(400); // and we do not know it at all exactly
    expect(points([{ a: 'g1', b: 'g0', won: 100, matches: 100 }], 'g1')).toBeGreaterThan(ten.points);
  });
  test('finds the true strengths again, and says honestly how sure it is', () => {
    const rng = new Rng(3);
    const truth = [0, 120, 200, 330, 380, 500, 640].map((x) => 1000 + x);
    let [inside, all] = [0, 0];
    for (let world = 0; world < 60; world++) {
      const meetings: Meeting[] = [];
      for (let i = 0; i < truth.length; i++)
        for (let j = 0; j < i; j++) {
          let won = 0;
          for (let k = 0; k < 20; k++) won += rng.uniform() < chance(truth[i]!, truth[j]!) ? 1 : 0;
          meetings.push({ a: `g${i}`, b: `g${j}`, won, matches: 20 });
        }
      const found = strengths(meetings, 'g0');
      truth.forEach((t, i) => {
        if (i === 0) return;
        const { points: p, giveOrTake } = found.get(`g${i}`)!;
        all++;
        if (Math.abs(p - t) <= giveOrTake) inside++;
      });
    }
    expect(inside / all).toBeGreaterThan(0.9);
    expect(inside / all).toBeLessThan(0.99);
  });
  test('whoever never met the others gets no number', () => {
    expect(() => strengths([{ a: 'x', b: 'y', won: 1, matches: 2 }], 'g0')).toThrow('never met');
    expect(() => strengths([{ a: 'x', b: 'g0', won: 3, matches: 2 }], 'g0')).toThrow('not a meeting');
  });
});

describe('opponents', () => {
  test('half of the time the newest, 30% one of the last ten, 20% an older one', () => {
    const rng = new Rng(1);
    const n = 40000;
    const count = new Array<number>(50).fill(0);
    for (let i = 0; i < n; i++) count[pickOpponent(50, rng)]!++;
    const older = count.slice(0, 40);
    expect(count[49]! / n).toBeCloseTo(0.53, 1);
    expect(older.reduce((a, b) => a + b) / n).toBeCloseTo(0.2, 1);
    expect(Math.min(...older)).toBeGreaterThan(0.6 * (0.2 / 40) * n); // nobody is left out
  });
  test('it also works with one, five and eleven saved brains', () => {
    const rng = new Rng(2);
    for (const saved of [1, 5, 11]) {
      const seen = new Set(Array.from({ length: 2000 }, () => pickOpponent(saved, rng)));
      expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: saved }, (_, i) => i));
    }
    expect(() => pickOpponent(0, rng)).toThrow();
  });
  test('official tests: ten opponents from the first to the newest', () => {
    expect(testOpponents(3)).toEqual([0, 1, 2]);
    const ten = testOpponents(100);
    expect(ten).toHaveLength(10);
    expect([ten[0], ten[9]]).toEqual([0, 99]);
    expect(new Set(testOpponents(11)).size).toBe(10);
  });
});
