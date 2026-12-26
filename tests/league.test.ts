import loadMujoco from '@mujoco/mujoco';
import { beforeAll, describe, expect, test } from 'vitest';
import { Rng } from '../src/sim/det.ts';
import { placeFor } from '../src/sim/attempt.ts';
import { DUEL_BRAIN, Duels } from '../src/sim/duelAttempt.ts';
import { Policy } from '../src/sim/policy.ts';
import { ALGORITHMS } from '../src/train/algorithms/index.ts';
import { ALONE_SEEDS, beforeOf, BEGINNER, closeToLeader, forgot, GROUP_SEEDS, LEAGUE_SEEDS, leagueStrength, MATCHES, pairs, type Played, playRoom, progress, type Room, score, starts, table } from '../src/train/league.ts';

const FIVE = ['es-s1', 'ppo-s1', 'td3-s1', 'sac-s1', 'mbpo-s1'];
const played = (seed: number, winner: Played['winner'], isVoid = false): Played => ({ seed, winner, seconds: 3, how: null, lost: [null, null], void: isVoid });
/** A league in which a wins with the chance that `wins` says. */
const pretend = (names: readonly string[], wins: (a: string, b: string) => number, rng: Rng): Room[] =>
  pairs(names).map(([a, b]) => ({ a, b, matches: starts().map((s) => played(s, rng.uniform() < wins(a, b) ? 'a' : 'b')) }));

describe('the plan', () => {
  test('who passes fewer than half of the tries alone had forgotten most of it before the matches began', () => {
    expect(forgot({ level: 3, tries: 100, passed: { 'ppo-s1': 62, 'td3-s1': 50, 'sac-s1': 6, 'es-s1': 0 } })).toEqual(['sac-s1', 'es-s1']);
  });
  test('five players make ten rooms, and everybody meets everybody else once', () => {
    const rooms = pretend(FIVE, () => 0.5, new Rng(1));
    expect(rooms).toHaveLength(10);
    for (const [a, b] of pairs(FIVE)) expect(rooms.filter((r) => r.a === a && r.b === b)).toHaveLength(1);
    for (const l of table(FIVE, rooms)) expect(l.matches).toBe(4 * MATCHES);
  });
  test('half of the matches in every room begin on each side, and no start is used twice', () => {
    expect(starts().filter((s) => placeFor(s) === 0)).toHaveLength(MATCHES / 2);
    expect(new Set(starts()).size).toBe(MATCHES);
    expect(LEAGUE_SEEDS + MATCHES).toBeLessThan(GROUP_SEEDS);
    expect(GROUP_SEEDS + MATCHES).toBeLessThan(ALONE_SEEDS);
  });
});

describe('the table', () => {
  test('a win is one point, a draw half a point, a void match nothing', () => {
    const rooms: Room[] = [{ a: 'x', b: 'y', matches: [played(1, 'a'), played(2, 'b'), played(3, null), played(4, 'a'), played(5, 'a', true)] }];
    expect(score(rooms)).toEqual({ a: 2, b: 1, drawn: 1 });
    expect(table(['y', 'x'], rooms)).toEqual([
      { name: 'x', won: 2, drawn: 1, lost: 1, points: 2.5, matches: 4 },
      { name: 'y', won: 1, drawn: 1, lost: 2, points: 1.5, matches: 4 },
    ]);
  });
  test('the strongest player comes first, is clearly the best, and the beginner has 1000', () => {
    const rng = new Rng(3);
    const rooms = pretend(FIVE, (a, b) => (a === 'td3-s1' ? 0.9 : b === 'td3-s1' ? 0.1 : 0.5), rng);
    const control = FIVE.flatMap((a) => pretend([a, BEGINNER], () => 0.8, rng));
    const lines = table(FIVE, rooms);
    expect(lines[0]!.name).toBe('td3-s1');
    expect(closeToLeader(lines, rooms)).toEqual([]);
    const s = leagueStrength(rooms, control);
    expect(s.get(BEGINNER)).toEqual({ points: 1000, giveOrTake: 0 });
    expect(Math.max(...[...s.values()].map((x) => x.points))).toBe(s.get('td3-s1')!.points);
  });
  test('among five equally strong players hardly anybody is called clearly the best', () => {
    const rng = new Rng(11);
    let clear = 0;
    for (let i = 0; i < 400; i++) {
      const rooms = pretend(FIVE, () => 0.5, rng);
      if (closeToLeader(table(FIVE, rooms), rooms).length === 0) clear++;
    }
    expect(clear / 400).toBeLessThan(0.05);
  });
  test('an AI is called stronger or weaker than before its matches only if chance hardly ever does that', () => {
    const rng = new Rng(5);
    const room = (share: number): Room => pretend(['x', beforeOf('x')], () => share, rng)[0]!;
    expect([room(0.9), room(0.1)].map(progress)).toEqual(['stronger', 'weaker']);
    let called = 0;
    for (let i = 0; i < 2000; i++) if (progress(room(0.5)) !== 'unclear') called++;
    expect(called / 2000).toBeLessThan(0.05);
    expect(progress({ matches: [played(1, 'a', true)] })).toBe('unclear'); // nothing but void matches
  });
});

describe('real matches', () => {
  let duels: Duels;
  beforeAll(async () => {
    duels = new Duels(await loadMujoco());
  });
  const brain = (seed: number): Policy => {
    const { params, norm } = ALGORITHMS.ppo.start(seed, DUEL_BRAIN);
    return new Policy(params, norm, DUEL_BRAIN);
  };
  test('the same room again gives the same matches, and the winner is the one who won in the ring', () => {
    const [x, y] = [brain(1), brain(2)];
    const seeds = starts().slice(0, 6);
    const room = playRoom(duels, ['x', 'y'], [x, y], seeds);
    expect(playRoom(duels, ['x', 'y'], [x, y], seeds)).toEqual(room);
    expect(room.matches.every((m) => m.void || m.winner === null || m.lost[m.winner === 'a' ? 1 : 0] !== null)).toBe(true);
    const direct = seeds.map((s) => duels.match(placeFor(s) === 0 ? [x, y] : [y, x], s));
    expect(direct.map((m, i) => (m.winner === null ? null : m.winner === placeFor(seeds[i]!) ? 'a' : 'b'))).toEqual(room.matches.map((m) => m.winner));
    expect(playRoom(duels, ['x', 'y'], [x, y], seeds, 0.1).matches.map((m) => [m.winner, m.seconds])).toEqual(seeds.map(() => [null, 0.1]));
  });
  test('whoever stays up beats whoever falls, from both sides', () => {
    const still = { act: () => new Float64Array(DUEL_BRAIN.moves) } as unknown as Policy;
    const falls = { act: () => new Float64Array(DUEL_BRAIN.moves).fill(1) } as unknown as Policy;
    expect(score([playRoom(duels, ['still', 'falls'], [still, falls], starts().slice(0, 10))])).toEqual({ a: 10, b: 0, drawn: 0 });
    expect(score([playRoom(duels, ['falls', 'still'], [falls, still], starts().slice(0, 10))])).toEqual({ a: 0, b: 10, drawn: 0 });
  });
});
