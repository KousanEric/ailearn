// Log rolling: every rule, every loophole that has to be closed, and whether the log behaves like a log.
import loadMujoco from '@mujoco/mujoco';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Actor } from '../src/sim/attempt.ts';
import { BATTLES } from '../src/sim/battles.ts';
import { TIMESTEP } from '../src/sim/chairModel.ts';
import { Rng } from '../src/sim/det.ts';
import { Policy, initialParams, neutralNorm } from '../src/sim/policy.ts';
import { hasMotor, ROLL_BRAIN, RollAttempts, motorFor } from '../src/sim/rollAttempt.ts';
import { RollDuels } from '../src/sim/rollDuel.ts';
import { type LogState, ROLL_LEVELS, ROLL_PRACTICE, ROLL_RULES, RollDuelJudge, RollJudge, type Roller, roller } from '../src/sim/rollJudge.ts';
import { LEN } from '../src/sim/chairModel.ts';
import { BAND_UP, HALF_APART, SLANT as RACE_SLANT } from '../src/sim/raceModel.ts';
import { LOG, LOG_INERTIA, SLANT } from '../src/sim/rollModel.ts';
import { ROLL_MOVES, RollSim } from '../src/sim/rollSim.ts';

const turning: LogState = { speed: 2, depth: 0.001, topSpeed: 5 };
type Change = (t: number) => Partial<Roller>;
type Log = (t: number) => Partial<LogState>;
const times = (seconds: number): number[] => Array.from({ length: Math.round(seconds / TIMESTEP) }, (_, i) => i * TIMESTEP);
const nothing = (): object => ({});
function alone(level: 1 | 2 | 3 | 4, seconds: number, change: Change = nothing, log: Log = nothing): RollJudge {
  const j = new RollJudge(ROLL_LEVELS[level]);
  for (const t of times(seconds)) if (!j.step({ ...roller(), ...change(t) }, { ...turning, ...log(t) })) break;
  return j;
}
function duel(a: Change, b: Change = nothing, log: Log = nothing, limit?: number): RollDuelJudge {
  const j = new RollDuelJudge(limit);
  for (const t of times(61)) if (!j.step([{ ...roller(), ...a(t) }, { ...roller(), ...b(t) }], { ...turning, ...log(t) })) break;
  return j;
}
const after = (from: number, what: Partial<Roller>): Change => (t) => (t >= from ? what : {});

describe('the basics', () => {
  test('ten seconds on the log, not a moment less', () => {
    for (const level of [1, 3, 4] as const) {
      expect(alone(level, 10).success).toBe(true);
      expect(alone(level, 10 - TIMESTEP).success).toBe(false);
    }
  });
  test('level 2 only counts the time in which the log turns', () => {
    expect(alone(2, 14, nothing, () => ({ speed: 0.49 })).reached).toBe(0);
    expect(alone(2, 10, nothing, () => ({ speed: -0.5 })).success).toBe(true); // backwards is fine too
    expect(alone(2, 14, nothing, (t) => ({ speed: t < 5 ? 0 : 1 })).success).toBe(false);
  });
  test.each([
    ['falls', { onMat: 1 }, 'on-mat'],
    ['sits, lies or holds on with the hands', { bodyOnLog: 1 }, 'body-on-log'],
    ['crosses the middle line', { toMiddle: -0.001 }, 'crossed-middle'],
    ['has impossible numbers', { toMiddle: NaN }, 'crossed-middle'],
  ] as const)('it is over when somebody %s', (_, what, why) => {
    const j = alone(3, 11, after(4, what));
    expect(j.failed).toBe(why);
    expect(j.reached).toBeCloseTo(4, 1);
  });
  test('a jump is allowed, hanging in the air is not', () => {
    const jump = (seconds: number): Change => (t) => (t >= 3 && t < 3 + seconds ? { down: [false, false] } : {});
    expect(alone(3, 11, jump(ROLL_RULES.maxAir - 0.02)).failed).toBeNull();
    expect(alone(3, 11, jump(ROLL_RULES.maxAir + 0.02)).failed).toBe('off-log');
    expect(alone(3, 11, (t) => ({ down: [t % 1 < 0.5, t % 1 >= 0.5] })).success).toBe(true); // one foot is always there
  });
  test('a foot inside the log, or numbers out of control: the simulation is wrong', () => {
    expect(alone(3, 11, nothing, (t) => ({ depth: t > 2 ? 0.0051 : 0.004 })).failed).toBe('sank-in');
    expect(alone(3, 11, nothing, () => ({ topSpeed: NaN })).failed).toBe('numbers-broke');
  });
});

describe('the duel', () => {
  test('who falls first has lost, whoever it is', () => {
    expect(duel(after(3, { onMat: 1 })).verdict).toMatchObject({ winner: 1, losses: ['on-mat', null] });
    expect(duel(nothing, after(3, { bodyOnLog: 2 })).verdict).toMatchObject({ winner: 0, losses: [null, 'body-on-log'] });
  });
  test('both within a tenth of a second: a draw', () => {
    expect(duel(after(3, { onMat: 1 }), after(3.09, { onMat: 1 })).verdict!.winner).toBeNull();
    expect(duel(after(3, { onMat: 1 }), after(3.12, { onMat: 1 })).verdict!.winner).toBe(1);
  });
  test('who reaches over the middle line and touches the other one has lost', () => {
    expect(duel(nothing, after(5, { reachesOver: true })).verdict).toMatchObject({ winner: 0, losses: [null, 'touched-opponent'] });
  });
  test('nobody turns the log for more than five seconds: a draw', () => {
    const v = duel(nothing, nothing, (t) => ({ speed: t < 4 ? 2 : 0.3 })).verdict!;
    expect(v).toMatchObject({ winner: null, still: true });
    expect(v.seconds).toBeCloseTo(9, 1);
    expect(duel(nothing, nothing, (t) => ({ speed: t % 5 < 4.8 ? 0 : 1 })).verdict!.still).toBe(false); // turned in time
  });
  test('a minute without a winner is a draw, and half a minute in a match from before D-111', () => {
    // A cosine changes its sign every 3.14 s.
    for (const [limit, seconds, turns] of [[undefined, 60, 19], [BATTLES.roll.firstTime, 30, 9]] as const) {
      const j = duel(nothing, nothing, (t) => ({ speed: 3 * Math.cos(t) }), limit);
      expect(j.verdict).toMatchObject({ winner: null, still: false, losses: [null, null] });
      expect(j.verdict!.seconds).toBeCloseTo(seconds, 2);
      expect(j.turns).toBe(turns);
    }
  });
  test('a match with an impossible foot does not count', () => {
    expect(duel(nothing, nothing, (t) => ({ depth: t > 3 ? 0.006 : 0 })).verdict).toMatchObject({ winner: null, void: 'sank-in' });
  });
});

let mj: Awaited<ReturnType<typeof loadMujoco>>;
beforeAll(async () => {
  mj = await loadMujoco();
});
const still: Actor = { act: () => new Float64Array(ROLL_MOVES) };
const brain = (seed: number): Policy => new Policy(initialParams(new Rng(seed), ROLL_BRAIN), neutralNorm(ROLL_BRAIN.obs), ROLL_BRAIN);
const weights = { alive: 1, upright: 1, top: 1, tread: 1, jerk: 0, effort: 0 };

describe('the log', () => {
  test('the slants that were written down as numbers are right', () => {
    const degrees = (x: number): number => (Math.asin(x) * 180) / Math.PI;
    expect(SLANT).toBeCloseTo(degrees((LOG.feetApart / 2 - 0.09) / (LEN.thigh + LEN.shank)), 12);
    expect(RACE_SLANT).toBeCloseTo(degrees((HALF_APART - 0.09 - 0.059) / (LEN.thigh + LEN.shank - BAND_UP)), 12);
  });
  test('without people it slows down evenly and never speeds up', () => {
    expect(LOG_INERTIA).toBeCloseTo(2.9, 1);
    const sim = new RollSim(mj, [0, 1]);
    sim.reset(1);
    const [q, v] = [sim.data.qpos as Float64Array, sim.data.qvel as Float64Array];
    for (const at of sim.hipsAt) q[at] = 8; // far away
    v[sim.logSpeed] = 5;
    let was = 5;
    for (let i = 1; i <= 500; i++) {
      sim.stepOnce();
      expect(sim.speed).toBeLessThan(was);
      was = sim.speed;
    }
    expect(was).toBeCloseTo(5 * Math.exp((-LOG.drag * 2) / LOG_INERTIA), 1); // two seconds
    sim.dispose();
  });
  test('at level 5 the starts take turns: one exactly like level 3, the next one exactly like level 4', () => {
    const world = new RollAttempts(mj);
    const run = (level: 3 | 4 | 5, seed: number) => {
      const r = world.run([brain(5)], seed, { level, weights, record: true });
      return { score: r.score, seconds: r.seconds, frames: r.frames, motor: r.facts['motor'] };
    };
    expect(run(5, 21)).toEqual(run(3, 21));
    expect(run(5, 22)).toEqual(run(4, 22));
    expect([21, 22, 23, 24].map((seed) => run(5, seed).motor)).toEqual([0, 1, 0, 1]);
    expect(Array.from({ length: 100 }, (_, i) => hasMotor(ROLL_LEVELS[5], 1_000_000 + i)).filter(Boolean)).toHaveLength(50);
  });
  test('locked means locked, and the motor follows its programme with somebody on it', () => {
    const sim = new RollSim(mj, [0]);
    sim.reset(1, 'locked');
    for (let i = 0; i < 250; i++) sim.stepOnce();
    expect(Math.abs((sim.data.qpos as Float64Array)[sim.logAngle]!)).toBeLessThan(0.001);
    const programme = motorFor(3);
    sim.reset(1, { motor: programme });
    for (let i = 0; i < 500; i++) {
      sim.stepOnce();
      expect(Math.abs(sim.speed - programme(sim.time - TIMESTEP))).toBeLessThan(0.25);
    }
    sim.dispose();
  });
  test('the programme of the motor: both directions, up to 8 rad/s and never more, and slower for beginners', () => {
    let [low, high] = [0, 0];
    for (let seed = 0; seed < 40; seed++) {
      const [full, quarter] = [motorFor(seed), motorFor(seed, 0.25)];
      for (let t = 0; t < 11; t += 0.05) {
        low = Math.min(low, full(t));
        high = Math.max(high, full(t));
        expect(quarter(t)).toBeCloseTo(full(t) / 4, 9);
      }
      expect(full(0)).toBe(0);
    }
    expect(high).toBeLessThanOrEqual(ROLL_PRACTICE.motorSpeed);
    expect(low).toBeGreaterThanOrEqual(-ROLL_PRACTICE.motorSpeed);
    expect(Math.min(high, -low)).toBeGreaterThan(7.5);
  });
  test('steps of one person turn the log under the feet of the other one', () => {
    const sim = new RollSim(mj, [0, 1]);
    sim.reset(4);
    const lean = new Float64Array(ROLL_MOVES);
    lean[5] = lean[13] = 1; // A pulls the toes up
    sim.move(0, lean);
    for (let i = 0; i < 150; i++) sim.stepOnce();
    expect(Math.abs(sim.speed)).toBeGreaterThan(0.2);
    sim.dispose();
  });
});

/** Both legs as hard and as fast as the muscles allow, in a rhythm of its own. */
function stamping(seed: number): Actor {
  const rng = new Rng(seed);
  const [period, shift, together] = [rng.range(8, 30), rng.uniform(), rng.uniform() < 0.3];
  let n = 0;
  return {
    act: () => {
      const t = n++ / period;
      const a = new Float64Array(ROLL_MOVES);
      for (const leg of [0, 1]) a.fill((t + shift + (together ? 0 : leg / 2)) % 1 < 0.5 ? 1 : -1, 3 + 8 * leg, 6 + 8 * leg);
      return a;
    },
  };
}

describe('attempts and matches', () => {
  test('nobody can escape a defeat by stamping a foot into the log', () => {
    const duels = new RollDuels(mj);
    let deepest = 0;
    for (let i = 0; i < 60; i++) {
      const m = duels.match([stamping(2 * i), stamping(2 * i + 1)], i);
      expect(m.void).toBeNull();
      deepest = Math.max(deepest, m.maxDepth);
    }
    expect(deepest).toBeLessThan(0.6 * ROLL_RULES.maxDepth); // before the finer steps: 19 mm
  });
  test('standing on a locked log works for a moment without any brain, and feet never sink in', () => {
    const r = new RollAttempts(mj).run([still], 1, { level: 1, weights });
    expect(r.seconds).toBeGreaterThan(1);
    expect(r.maxOverlap).toBeLessThan(ROLL_RULES.maxDepth);
    expect(r.failed).toMatch(/on-mat|body-on-log|off-log/);
  });
  test('both ends of the log are the same for a brain', () => {
    const sims = ([0, 1] as const).map((place) => new RollAttempts(mj, place));
    // Exactly mirrored starts, without the random differences between left and right.
    const looks = sims.map((s) => s.run([still], 2, { level: 3, weights }).seconds);
    expect(Math.abs(looks[0]! - looks[1]!)).toBeLessThan(1.5);
  });
  test('the same brains and the same seed give the same match again', () => {
    const duels = new RollDuels(mj);
    const once = duels.match([brain(1), brain(2)], 5, { record: true });
    expect(once.frames.length).toBe(once.speeds.length);
    duels.match([brain(3), brain(4)], 6);
    expect(duels.match([brain(1), brain(2)], 5, { record: true })).toEqual(once);
    expect(new RollDuels(mj).match([brain(1), brain(2)], 5, { record: true })).toEqual(once);
    // A shorter limit only ends the same match earlier.
    const cut = duels.match([brain(1), brain(2)], 5, { record: true, limit: 0.2 });
    expect(once.seconds).toBeGreaterThan(0.25);
    expect(cut).toMatchObject({ winner: null, still: false, losses: [null, null], how: null });
    expect(cut.seconds).toBeCloseTo(0.2, 6);
    expect(cut.frames).toEqual(once.frames.slice(0, cut.frames.length));
  });
  test('a brain against itself: no end of the log is better', () => {
    const duels = new RollDuels(mj);
    let points = 0;
    for (let i = 0; i < 40; i++) {
      const v = duels.match([brain(5), brain(5)], 100 + i);
      points += v.winner === 0 ? 1 : v.winner === null ? 0.5 : 0;
      expect(v.void).toBeNull();
    }
    expect(points).toBeGreaterThan(10); // 11 to 29 of 40 in 99.6 of 100 cases
    expect(points).toBeLessThan(30);
  });
});
