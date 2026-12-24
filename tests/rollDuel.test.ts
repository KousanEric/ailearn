// Matches on the log: who turned it, how a match was won, what the learner gets, and practice against the own past.
import { deserialize, serialize } from 'node:v8';
import loadMujoco from '@mujoco/mujoco';
import { beforeAll, describe, expect, test } from 'vitest';
import { type Actor, type Witness, placeFor } from '../src/sim/attempt.ts';
import { BATTLES, BATTLE_IDS } from '../src/sim/battles.ts';
import { TIMESTEP } from '../src/sim/chairModel.ts';
import { EVENTS } from '../src/sim/events.ts';
import { Policy } from '../src/sim/policy.ts';
import { CONTROL_DT, ROLL_BRAIN } from '../src/sim/rollAttempt.ts';
import { RollDuelAttempts, RollDuels, stopped } from '../src/sim/rollDuel.ts';
import { LOG, LOG_INERTIA } from '../src/sim/rollModel.ts';
import { ROLL_MOVES } from '../src/sim/rollSim.ts';
import { ALGORITHMS } from '../src/train/algorithms/index.ts';
import { ROLL_DUEL, duelTask } from '../src/train/config.ts';
import { DUEL_TEST_EVERY, type DuelSnapshot, Duellist, type OfficialRow, type PractiseRow, beginner } from '../src/train/duellist.ts';
import type { RunJobs } from '../src/train/learner.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

let mj: Awaited<ReturnType<typeof loadMujoco>>;
let world: RollDuelAttempts;
beforeAll(async () => {
  mj = await loadMujoco();
  world = new RollDuelAttempts(mj);
});
const brain = (seed: number): Policy => {
  const { params, norm } = ALGORITHMS.ppo.start(seed, ROLL_BRAIN);
  return new Policy(params, norm, ROLL_BRAIN);
};
/** Wants to stand as at the beginning. */
const still: Actor = { act: () => new Float64Array(ROLL_MOVES) };
/** Every movement as far as it goes: off the log at once. */
const falls: Actor = { act: () => new Float64Array(ROLL_MOVES).fill(1) };
const only = duelTask(Infinity, [], 'roll').weights;

describe('who turns the log', () => {
  test('what the two people do to it, minus the friction of the bearings, explains how its speed changes', () => {
    const duels = new RollDuels(mj);
    const { sim, senses } = duels;
    let [checked, wrong] = [0, 0];
    for (let seed = 0; seed < 6; seed++) {
      sim.reset(seed);
      senses.begin();
      const people = [brain(seed), brain(seed + 50)];
      let [was, twist, most] = [sim.speed, 0, 0];
      for (let step = 0; step < 100; step++) {
        if (step % 5 === 0) people.forEach((p, w) => sim.move(w, p.act(senses.look(w, duels.last[w]!, 0))));
        sim.stepOnce();
        senses.measure();
        // Hands and knees on the log would turn it too, and belong to nobody's feet.
        if (senses.people.some((p) => p.bodyOnLog > 0 || p.onMat > 0)) break;
        twist += (senses.twist(0) + senses.twist(1) - LOG.drag * sim.speed) * TIMESTEP;
        most = Math.max(most, Math.abs(sim.speed));
        checked++;
      }
      wrong = Math.max(wrong, Math.abs(LOG_INERTIA * (sim.speed - was) - twist) / (LOG_INERTIA * most));
      was = sim.speed;
    }
    expect(checked).toBeGreaterThan(200);
    expect(wrong).toBeLessThan(0.1); // measured: 5%. The feet are read once for every two steps of the engine
  });
});

describe('a sudden stop', () => {
  const n = (seconds: number): number => Math.round(seconds / CONTROL_DT);
  /** 2 s at one speed, then down to `to` within `within` seconds, and it is over `later` seconds after that. */
  const speeds = (fast: number, to: number, within: number, later: number): number[] => [
    ...Array.from({ length: n(2) }, () => fast),
    ...Array.from({ length: n(within) }, (_, i) => fast + ((to - fast) * (i + 1)) / n(within)),
    ...Array.from({ length: n(later) }, () => to),
  ];
  const by = (path: number[], a: number, b: number): [number, number][] => path.map(() => [a, b]);
  test('the log loses half of its speed, the winner did it, and the other one falls within a second', () => {
    const path = speeds(4, 1, 0.3, 0.5);
    expect(stopped(path, by(path, -30, 5), 0)).toBe(true);
    expect(stopped(path, by(path, 5, -30), 1)).toBe(true);
    const back = path.map((x) => -x); // the same backwards
    expect(stopped(back, by(back, 30, -5), 0)).toBe(true);
  });
  test('it does not count if the loser braked by stumbling, if it was slow, too gentle or too long ago', () => {
    const path = speeds(4, 1, 0.3, 0.5);
    expect(stopped(path, by(path, -5, -30), 0)).toBe(false);
    for (const p of [speeds(1.5, 0, 0.3, 0.5), speeds(4, 2.5, 0.3, 0.5), speeds(4, 1, 2, 0.1), speeds(4, 1, 0.3, 1.5)]) expect(stopped(p, by(p, -30, 5), 0)).toBe(false);
  });
});

describe('a match, seen by the one who learns', () => {
  test('winning is worth 1, losing -1, from both ends of the log', () => {
    for (const seed of [10, 11]) {
      const winner = world.run([still], seed, { level: 4, weights: only, opponent: falls });
      const loser = world.run([falls], seed, { level: 4, weights: only, opponent: still });
      expect(winner.facts['place']).toBe(placeFor(seed));
      expect([winner.score, winner.seconds, winner.success, winner.failed]).toEqual([1, 1, true, null]);
      expect([loser.score, loser.seconds, loser.success]).toEqual([-1, 0, false]);
      expect(loser.failed).not.toBeNull();
    }
  });
  test('a draw costs both a little', () => {
    // The same movements from both ends: they fall at the same moment now and then.
    const all = Array.from({ length: 60 }, (_, i) => world.run([falls], i, { level: 4, weights: only, opponent: falls }));
    const draws = all.filter((r) => r.seconds === 0.5 && !r.facts['void']);
    expect(draws.length).toBeGreaterThan(0);
    for (const r of draws) expect(r.score).toBeCloseTo(-ROLL_DUEL.draw, 9);
  });
  test('every movement gets its points, together they are the score, and the help ends', () => {
    let [acts, ended] = [0, null as boolean | null];
    const points: number[] = [];
    const learner: Actor & Witness = {
      act: () => (acts++, new Float64Array(ROLL_MOVES)),
      reward: (x) => points.push(x),
      end: (obs, failed) => {
        ended = failed;
        expect(obs).toHaveLength(ROLL_BRAIN.obs);
      },
    };
    const r = world.run([learner], 4, { level: 4, weights: duelTask(0, [], 'roll').weights, opponent: falls, witnesses: [learner] });
    expect(points).toHaveLength(acts);
    expect(points.reduce((a, b) => a + b)).toBeCloseTo(r.score, 9);
    expect(points.at(-1)).toBeGreaterThan(0.9);
    expect(ended).toBe(true);
    expect(Math.abs(r.score - 1)).toBeLessThan(0.3);
    expect(Object.entries(duelTask(ROLL_DUEL.guideHours, [], 'roll').weights).filter(([, x]) => x !== 0).map(([k]) => k)).toEqual(['win', 'draw']);
  });
});

describe('fighting against the own past', () => {
  const runner = (): RunJobs => {
    const worker = new RolloutWorker(mj);
    return async (jobs) => jobs.map((job, id) => worker.run({ ...job, id }));
  };
  test('an official test, then practice, and it can be interrupted at any time', async () => {
    const run = runner();
    const mind = ALGORITHMS.ppo.start(7, ROLL_BRAIN);
    mind.params = mind.params.map((x, i) => x + 0.05 * Math.sin(i));
    const ai = new Duellist(ALGORITHMS.ppo, 7, DUEL_TEST_EVERY, { beginner: beginner('roll'), mind }, 'roll');
    const first = (await ai.advance(run)).row as OfficialRow;
    expect([first.type, first.against.length, first.void]).toEqual(['official', 1, 0]);
    expect(first.matches.every((m) => m.how === null || m.how === 'alone' || m.how === 'stopped')).toBe(true);
    const again = new Duellist(ALGORITHMS.ppo, 7, DUEL_TEST_EVERY, deserialize(serialize(ai.snapshot)) as DuelSnapshot, 'roll');
    const [a, b] = [(await ai.advance(run)).row as PractiseRow, (await again.advance(runner())).row as PractiseRow];
    expect(a.type).toBe('duels');
    expect(a.of).toBeGreaterThan(0);
    expect(b).toEqual(a);
    expect(again.snapshot.mind.params).toEqual(ai.snapshot.mind.params);
  });
  test('the senses about the opponent are zero for somebody alone, and only those', () => {
    for (const id of BATTLE_IDS) {
      const { brain: shape, open } = EVENTS[id];
      const [from, to] = BATTLES[id].opponentSenses;
      const highest = (sim: ReturnType<typeof open>, opponent?: Actor): number[] => {
        const most = new Array<number>(shape.obs).fill(0);
        const { params, norm } = ALGORITHMS.ppo.start(1, shape);
        const p = new Policy(params, norm, shape);
        const eye: Actor = { act: (o) => (o.forEach((x, i) => (most[i] = Math.max(most[i]!, Math.abs(x)))), p.act(o)) };
        const weights = duelTask(0, [], id).weights;
        for (let seed = 0; seed < 4; seed++) sim.run([eye], seed, { level: 3, help: 0.5, weights: opponent ? weights : { ...weights, alive: 0, upright: 0, hop: 0, air: 0, near: 0, slip: 0, top: 0, tread: 0, jerk: 0, effort: 0 }, ...(opponent && { opponent }) });
        return most;
      };
      const alone = highest(open(mj));
      const together = highest(BATTLES[id].open(mj), { act: () => new Float64Array(shape.act) });
      for (let i = from; i < to; i++) expect([alone[i], together[i]! > 0]).toEqual([0, true]);
      expect(alone[from - 1]).toBeGreaterThan(0);
      expect(alone[to]).toBeGreaterThan(0);
    }
  });
});
