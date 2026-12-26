import { describe, expect, it } from 'vitest';
import { Rng } from '../src/sim/det.ts';
import type { LiveAi } from '../src/train/exported.ts';
import { compareClimbs, compareRooms, needed, outcome, pairsWon, planned, summarise, verdict } from '../src/train/compare.ts';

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
  it('in a final with levels, the higher level wins, then the fewer hours; two without a level are equal', () => {
    const at = (...passed: number[]): LiveAi => ({ climb: { passed, hours: 99, level: 1 } }) as unknown as LiveAi;
    const nobody = [at(), at(), at(), at(), at()];
    expect(compareClimbs([at(5, 9), at(1), at(1), at(1), at(1)], nobody)).toEqual({ won: 25, pairs: 25, verdict: 'first' });
    // Four of five got to level 1: the fifth is only equal to pure luck, and 22.5 pairs are not enough.
    expect(compareClimbs([at(1), at(1), at(1), at(1), at()], nobody)).toEqual({ won: 22.5, pairs: 25, verdict: 'no clear difference' });
    expect(compareClimbs([at(3), at(30, 31)], [at(2), at(4)])).toMatchObject({ won: 3 });
  });
  it('asks only the questions whose ways of practising are in the final', () => {
    const asked = (...rooms: Parameters<typeof planned>[0]): string[] => planned(rooms).map((q) => `${q.hypothesis} ${q.first} ${q.second}`);
    expect(asked('luck', 'es', 'ppo', 'td3', 'sac', 'mbpo')).toEqual(['H1 es luck', 'H1 ppo luck', 'H1 td3 luck', 'H1 sac luck', 'H1 mbpo luck', 'H2 ppo es', 'H3 sac ppo', 'H4 mbpo sac', 'H5 sac td3']);
    expect(asked('luck', 'grpo', 'ppo', 'td3', 'sac', 'mbpo').slice(5)).toEqual(['H3 sac ppo', 'H4 mbpo sac', 'H5 sac td3']);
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
