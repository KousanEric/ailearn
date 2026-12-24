import { describe, expect, it } from 'vitest';
import { Rng } from '../src/sim/det.ts';
import type { LiveAi } from '../src/train/exported.ts';
import { compareRooms, needed, outcome, pairsWon, summarise, verdict } from '../src/train/compare.ts';

const ai = (learnedAfter: number | null, hold: number): LiveAi =>
  ({ learnedAt: learnedAfter === null ? null : 7, tests: [{ generation: 7, simHours: learnedAfter ?? 6, median: hold }], finished: true }) as unknown as LiveAi;

describe('comparing rooms', () => {
  it('counts pairs, and ties as half', () => {
    expect(pairsWon([1, 2], [3, 3], (x, y) => x < y)).toBe(4);
    expect(pairsWon([1, 3], [3, 3], (x, y) => x < y)).toBe(3);
    expect(pairsWon([Infinity], [Infinity], (x, y) => x < y)).toBe(0.5);
  });
  it('needs 23 of 25 pairs', () => {
    expect(verdict(23, 5, 5)).toBe('first');
    expect(verdict(22.5, 5, 5)).toBe('no clear difference');
    expect(verdict(2, 5, 5)).toBe('second');
  });
  it('is just as strict with ten AIs in a room: 79 of 100 pairs', () => {
    expect(needed(5, 5)).toBe(23);
    expect(needed(10, 10)).toBe(79);
    expect(verdict(79, 10, 10)).toBe('first');
    expect(verdict(78.5, 10, 10)).toBe('no clear difference');
    expect(verdict(21, 10, 10)).toBe('second');
    // Dealt at random many times: 79 pairs or more, either way round, in 2.9% of cases; 78 or more in 3.6%.
    const rng = new Rng(5);
    const deal = (): number => {
      const x = Array.from({ length: 20 }, () => rng.uniform());
      return pairsWon(x.slice(0, 10), x.slice(10), (p, q) => p < q);
    };
    const won = Array.from({ length: 40000 }, deal).map((w) => Math.max(w, 100 - w));
    expect(won.filter((w) => w >= 79).length / won.length).toBeCloseTo(0.0288, 2);
  });
  it('never calls three against three different: even 9 of 9 pairs happen by chance in one case out of ten', () => {
    expect(needed(3, 3)).toBe(Infinity);
    expect(verdict(9, 3, 3)).toBe('no clear difference');
  });
  it('is right by chance in 8 of the 252 ways to split ten different AIs', () => {
    let uneven = 0;
    let all = 0;
    for (let bits = 0; bits < 1024; bits++) {
      const a = Array.from({ length: 10 }, (_, i) => i).filter((i) => bits & (1 << i));
      if (a.length !== 5) continue;
      const b = Array.from({ length: 10 }, (_, i) => i).filter((i) => !(bits & (1 << i)));
      all++;
      if (verdict(pairsWon(a, b, (x, y) => x < y), 5, 5) !== 'no clear difference') uneven++;
    }
    expect([uneven, all]).toEqual([8, 252]);
  });
  it('does not call an AI that never learned "zero hours"', () => {
    expect(outcome(ai(null, 9.9)).hoursToLearn).toBe(Infinity);
    const fast = summarise('sac', [1, 1.2, 1.1, 2, 1.5].map((h) => ai(h, 10)));
    const never = summarise('es', [1, 2, 3, 4, 5].map(() => ai(null, 2)));
    expect(fast.hours).toBe(1.2);
    expect(never.hours).toBe(Infinity);
    expect(compareRooms(fast, never)).toMatchObject({ byHours: 25, hours: 'first', byHold: 25, hold: 'first' });
  });
});
