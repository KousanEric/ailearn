import { deserialize, serialize } from 'node:v8';
import loadMujoco from '@mujoco/mujoco';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Actor, Witness } from '../src/sim/attempt.ts';
import { placeFor } from '../src/sim/attempt.ts';
import { DUEL_BRAIN, DuelAttempts } from '../src/sim/duelAttempt.ts';
import { DUEL_MOVES } from '../src/sim/duelSim.ts';
import { Policy, neutralNorm } from '../src/sim/policy.ts';
import { ALGORITHMS, type AlgorithmId } from '../src/train/algorithms/index.ts';
import { DUEL, duelTask } from '../src/train/config.ts';
import { DUEL_TEST_EVERY, Duellist, type DuelSnapshot, MATCHES, type PractiseRow, type OfficialRow, meetingsOf } from '../src/train/duellist.ts';
import type { RunJobs } from '../src/train/learner.ts';
import { RolloutWorker, opponentFor } from '../src/train/rollouts.ts';
import { strengths } from '../src/train/strength.ts';

let mj: Awaited<ReturnType<typeof loadMujoco>>;
let world: DuelAttempts;
beforeAll(async () => {
  mj = await loadMujoco();
  world = new DuelAttempts(mj);
});
const still: Actor = { act: () => new Float64Array(DUEL_MOVES) };
/** Lets go of balance at once: bends the standing knee and falls. */
const falls: Actor = { act: () => new Float64Array(DUEL_MOVES).fill(1) };
const only = duelTask(Infinity, []).weights;

describe('a match, seen by the one who learns', () => {
  test('winning is worth 1, losing -1, from both sides of the ring', () => {
    for (const seed of [10, 11]) {
      const winner = world.run([still], seed, { level: 4, weights: only, opponent: falls });
      const loser = world.run([falls], seed, { level: 4, weights: only, opponent: still });
      expect(winner.facts['place']).toBe(placeFor(seed));
      expect([winner.score, winner.seconds, winner.success, winner.failed]).toEqual([1, 1, true, null]);
      expect([loser.score, loser.seconds, loser.success]).toEqual([-1, 0, false]);
      expect(loser.failed).not.toBeNull();
    }
    expect(placeFor(10)).not.toBe(placeFor(11));
  });
  test('when the time is over it is a draw, and costs both half a point', () => {
    for (const seed of [10, 11]) {
      const r = world.run([still], seed, { level: 4, weights: only, opponent: falls, matchTime: 0.1 });
      expect([r.score, r.seconds, r.success, r.failed]).toEqual([-0.5, 0.5, false, null]);
      expect(r.duration).toBeCloseTo(0.1, 6);
    }
    expect(DUEL.matchTime).toBe(60);
    const { params, norm } = ALGORITHMS.ppo.start(7, DUEL_BRAIN);
    const task = duelTask(0, [{ params, norm }]);
    expect(task.matchTime).toBe(60);
    // The one who plays the matches really gets to know the limit.
    const [short] = new RolloutWorker(mj).run({ ...task, matchTime: 0.1, id: 0, params, norm, kind: { test: { seeds: [1] } } }).results;
    expect(short!.duration).toBeCloseTo(0.1, 6);
  });
  test('every movement gets its points, and together they are the score', () => {
    let [acts, ended] = [0, null as boolean | null];
    const points: number[] = [];
    const learner: Actor & Witness = {
      act: () => (acts++, new Float64Array(DUEL_MOVES)),
      reward: (x) => points.push(x),
      end: (obs, failed) => {
        ended = failed;
        expect(obs).toHaveLength(DUEL_BRAIN.obs);
      },
    };
    const r = world.run([learner], 4, { level: 4, weights: duelTask(0, []).weights, opponent: falls, witnesses: [learner] });
    expect(points).toHaveLength(acts);
    expect(points.reduce((a, b) => a + b)).toBeCloseTo(r.score, 9);
    expect(points.at(-1)).toBeGreaterThan(0.9);
    expect(ended).toBe(true);
  });
  test('the help at the beginning is small, and ends', () => {
    const r = world.run([still], 2, { level: 4, weights: duelTask(0, []).weights, opponent: falls });
    expect(Math.abs(r.score - 1)).toBeLessThan(0.3);
    const late = duelTask(DUEL.guideHours, []).weights;
    expect(Object.entries(late).filter(([, x]) => x !== 0).map(([k]) => k)).toEqual(['win', 'draw']);
  });
});

test('two neighbouring starts have the same opponent, once from each side', () => {
  const met = new Set<number>();
  for (let seed = 0; seed < 200; seed += 2) {
    expect(opponentFor(seed, 8)).toBe(opponentFor(seed + 1, 8));
    met.add(opponentFor(seed, 8));
  }
  expect(met.size).toBe(8);
});

describe('fighting against the own past', () => {
  const beginner = (seed: number, id: AlgorithmId) => ALGORITHMS[id].start(seed, DUEL_BRAIN);
  const runner = (): RunJobs => {
    const worker = new RolloutWorker(mj);
    return async (jobs) => jobs.map((job, id) => worker.run({ ...job, id }));
  };
  for (const id of ['ppo', 'td3', 'es'] as const)
    test(`${id}: an official test, then practice, and it can be interrupted at any time`, async () => {
      const run = runner();
      const mind = beginner(7, id);
      // Somebody a little different from the beginner, as if it had learned the basics.
      mind.params = mind.params.map((x, i) => x + 0.05 * Math.sin(i));
      const ai = new Duellist(ALGORITHMS[id], 7, Infinity, { beginner: beginner(7, id), mind });
      const first = (await ai.advance(run)).row as OfficialRow;
      expect(first.type).toBe('official');
      expect(first.against).toHaveLength(1);
      expect(first.against[0]!.matches).toBeLessThanOrEqual(MATCHES);
      expect(ai.snapshot.saved).toHaveLength(2);
      const stored = deserialize(serialize(ai.snapshot)) as DuelSnapshot;
      const again = new Duellist(ALGORITHMS[id], 7, Infinity, stored);
      const [a, b] = [(await ai.advance(run)).row as PractiseRow, (await again.advance(runner())).row as PractiseRow];
      expect(a.type).toBe('duels');
      expect(a.of).toBeGreaterThan(0);
      expect(b).toEqual(a);
      expect(again.snapshot.mind.params).toEqual(ai.snapshot.mind.params);
    });
  test('up to ten opponents, ten matches each, and one strength for everybody', async () => {
    const run = runner();
    const mind = beginner(3, 'ppo');
    const saved = Array.from({ length: 12 }, (_, g) => ({ generation: g, norm: neutralNorm(DUEL_BRAIN.obs), params: mind.params.map((x, i) => x + 0.03 * g * Math.sin(i)) }));
    mind.round = 12;
    const ai = new Duellist(ALGORITHMS.ppo, 3, DUEL_TEST_EVERY, { mind, saved, counters: { matches: 0, simSteps: DUEL_TEST_EVERY, nextTest: DUEL_TEST_EVERY } });
    const row = (await ai.advance(run)).row as OfficialRow;
    expect(row.against.map((m) => m.generation)).toEqual([0, 1, 2, 4, 5, 6, 7, 9, 10, 11]);
    expect(row.winRate).toBeGreaterThanOrEqual(0);
    expect(row.winRate).toBeLessThanOrEqual(1);
    expect(ai.finished).toBe(true);
    const all = strengths(meetingsOf([row], (g) => `g${g}`), 'g0');
    expect(all.get('g0')!.points).toBe(1000);
    expect(all.size).toBe(11);
  });
  test('a brain against itself wins about half of the time: no side of the ring is better', () => {
    const mind = beginner(5, 'ppo');
    const me = (): Policy => new Policy(mind.params, mind.norm, DUEL_BRAIN);
    let points = 0;
    for (let i = 0; i < 40; i++) points += world.run([me()], 5000 + i, { level: 4, weights: only, opponent: me() }).seconds;
    // 40 fair matches stay between 11 and 29 points in 99.6 of 100 cases, and every start is played from both sides.
    expect(points).toBeGreaterThan(10);
    expect(points).toBeLessThan(30);
  });
});
