import { describe, expect, test } from 'vitest';
import { circles, duelAi, shareAgainst, strengthOf } from '../src/train/duelHistory.ts';
import type { MatchRow, OfficialRow, PractiseRow } from '../src/train/duellist.ts';

const id = { name: 'ppo-s1-duel', event: 'duel', strategy: 'ppo', number: 1, world: 'x', matchTime: 60, budgetHours: 3 } as const;
/** `won` of ten against every opponent. */
const row = (generation: number, simHours: number, met: Record<number, number>, how: MatchRow['how'] = 'alone'): OfficialRow => {
  const against = Object.entries(met).map(([g, won]) => ({ generation: Number(g), won, drawn: 0, matches: 10 }));
  const matches = against.flatMap((a) =>
    Array.from({ length: 10 }, (_, i): MatchRow => ({ opponent: a.generation, seed: 3_000_000 + i, place: (i % 2) as 0 | 1, points: i < a.won ? 1 : 0, seconds: 3, how, lost: null, other: null })),
  );
  const won = against.reduce((n, a) => n + a.won, 0);
  return { type: 'official', generation, simHours, practised: 100 * simHours, winRate: won / matches.length, against, matches, void: 0 };
};

describe('the story of one AI in its duels', () => {
  const rows = [row(500, 0, { 0: 9 }), row(600, 1, { 0: 9, 500: 6 }, 'knocked'), row(700, 2, { 0: 10, 500: 7, 600: 8 }, 'dodged')];
  const now: PractiseRow = { type: 'duels', generation: 750, matches: 260, simSteps: 2.5 * 900_000, won: 3, drawn: 0, of: 6 };
  test('where it is now, and when it has finished', () => {
    const ai = duelAi(id, rows, now);
    expect([ai.generation, ai.practised, ai.hours, ai.finished]).toEqual([750, 260, 2.5, false]);
    expect(duelAi(id, [...rows, row(800, 3.001, { 0: 10 })], now).finished).toBe(true);
    expect(ai.tests[1]!.wins).toEqual({ knocked: 15, dodged: 0, stopped: 0, alone: 0 });
  });
  test('on the log other things are worth telling', () => {
    const log = [row(500, 0, { 0: 0 }), row(600, 1, { 0: 9, 500: 6 }), row(700, 2, { 0: 10, 600: 8 }, 'stopped')];
    expect(duelAi({ ...id, event: 'roll' }, log).firsts.map((f) => [f.kind, f.generation])).toEqual([['beat-beginner', 600], ['stopped', 700]]);
  });
  test('first times come from real official matches', () => {
    expect(duelAi(id, rows).firsts).toEqual([
      { kind: 'knocked-beginner', generation: 600, opponent: 0, seed: 3_000_000, place: 0 },
      { kind: 'dodged', generation: 700, opponent: 0, seed: 3_000_000, place: 0 },
    ]);
  });
  test('stronger brains have more points, and generation 0 has 1000', () => {
    const s = strengthOf(duelAi(id, rows));
    expect(s.get(0)!.points).toBe(1000);
    expect(s.get(500)!.points).toBeGreaterThan(1000);
    expect(s.get(700)!.points).toBeGreaterThan(s.get(500)!.points);
  });
  test('who beats whom, from both sides, and circles are found', () => {
    const ai = duelAi(id, rows);
    expect(shareAgainst(ai, 700, 500)).toEqual({ share: 0.7, matches: 10 });
    expect(shareAgainst(ai, 500, 700)!.share).toBeCloseTo(0.3);
    expect(shareAgainst(ai, 0, 0)).toBeNull();
    expect(circles(ai)).toEqual([]);
    // 0 beats 700, 700 beats 600, 600 beats 0.
    expect(circles(duelAi(id, [row(600, 1, { 0: 9 }), row(700, 2, { 0: 2, 600: 8 })]))).toEqual([[0, 700, 600]]);
  });
});
