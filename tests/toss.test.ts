// Toss and catch: every rule and every loophole that has to be closed.
import loadMujoco from '@mujoco/mujoco';
import { beforeAll, describe, expect, test } from 'vitest';
import type { Actor } from '../src/sim/attempt.ts';
import { TIMESTEP } from '../src/sim/chairModel.ts';
import { Rng } from '../src/sim/det.ts';
import { PERSON_JOINTS } from '../src/sim/pairBody.ts';
import { Policy, initialParams, neutralNorm } from '../src/sim/policy.ts';
import { TOSS_BRAIN, TossAttempts } from '../src/sim/tossAttempt.ts';
import { TOSS_LEVELS, TOSS_RULES, TossJudge, type TossMeasurement, quiet } from '../src/sim/tossJudge.ts';
import { DUMMY, DUMMY_JOINTS } from '../src/sim/tossModel.ts';
import { TOSS_MOVES } from '../src/sim/tossSim.ts';
import { TASKS } from '../src/train/config.ts';

/** The dummy lies quietly in the arms of all three. */
const lying: Partial<TossMeasurement> = { arms: [150, 150, 140], armsUp: 430, peopleUp: 441, touched: 6, load: 1 };
/** It flies: nobody touches it. */
const flying: Partial<TossMeasurement> = { arms: [0, 0, 0], armsUp: 0, peopleUp: 0, touched: 0, load: 0, speed: 2 };
type Change = (t: number) => Partial<TossMeasurement>;
function play(level: 1 | 2 | 3 | 4, seconds: number, change: Change): TossJudge {
  const j = new TossJudge(TOSS_LEVELS[level]);
  for (let i = 0; i < Math.round(seconds / TIMESTEP); i++) if (!j.step({ ...quiet(), ...lying, ...change(i * TIMESTEP) })) break;
  return j;
}
/** Lies still for a second, then flies up and down again over `high` metres, and is caught where it was let go. */
const G = 9.81;
const toss = (high: number, aside = 0, after: Partial<TossMeasurement> = {}): Change => {
  const v = Math.sqrt(2 * G * high);
  const air = (2 * v) / G;
  return (t) => {
    const s = t - 1;
    if (s < 0) return {};
    if (s <= air + TIMESTEP) return { ...flying, at: [(aside * s) / air, 0, 1.2 + v * s - (G * s * s) / 2] };
    return { at: [aside, 0, 1.2], ...after };
  };
};

describe('catching', () => {
  test('two seconds, without a break', () => {
    expect(play(1, 2, () => ({})).success).toBe(true);
    expect(play(1, 2 - TIMESTEP, () => ({})).success).toBe(false);
    expect(play(1, 3, (t) => (Math.abs(t - 1.5) < TIMESTEP ? { speed: 0.4 } : {})).success).toBe(false);
  });
  const free: Partial<TossMeasurement> = { arms: [0, 0, 0], armsUp: 0, peopleUp: 0 };
  /** For `off` steps of every `every`, the arms are not pushing. */
  const trembling = (off: number, every: number): Change => (t) => (Math.round(t / TIMESTEP) % every < off && t > 0.5 ? free : {});
  test('a contact that trembles for a moment of 4 ms does not end the hold', () => {
    expect(play(1, 2.1, trembling(1, 5)).success).toBe(true);
    // Only one of two holders trembles.
    expect(play(1, 2.1, (t) => (Math.round(t / TIMESTEP) % 3 ? {} : { arms: [200, 0, 0] })).success).toBe(true);
  });
  test('but letting go does, even for a tenth of a second', () => {
    const letGo = (seconds: number): Change => (t) => (t >= 1.5 && t < 1.5 + seconds ? free : {});
    expect(play(1, 3.4, letGo(0.1)).success).toBe(false);
    expect(play(1, 3.7, letGo(0.1)).success).toBe(true); // two new seconds after it
    expect(play(1, 6, trembling(15, 60)).success).toBe(false); // letting go again and again
  });
  test('only the forces are averaged: everything else has to be right at every moment', () => {
    for (const wrong of [{ speed: 0.31 }, { lean: 0.2 }, { faceUp: false }, { at: [0, 0, 0.69] }] as Partial<TossMeasurement>[]) {
      expect(play(1, 3, (t) => (Math.abs(t - 1.5) < TIMESTEP / 2 ? wrong : {})).success).toBe(false);
    }
  });
  test.each([
    ['moves too fast', { speed: 0.31 }],
    ['is too close to the floor: nobody may squat until it lands softly', { at: [0, 0, 0.69] }],
    ['lies flat', { lean: Math.sin((14 * Math.PI) / 180) }],
    ['stands almost upright', { lean: Math.sin((61 * Math.PI) / 180) }],
    ['hangs with its head down', { lean: -0.5 }],
    ['lies face down', { faceUp: false }],
    ['is held by the arms of one person only', { arms: [400, 5, 0] }],
    ['lies on heads and shoulders instead of arms', { armsUp: 200 }],
    ['has impossible numbers', { lean: NaN }],
  ] as [string, Partial<TossMeasurement>][])('does not count while the dummy %s', (_, what) => {
    const j = play(1, 6, () => what);
    expect(j.reached).toBe(0);
    expect(j.success).toBe(false);
  });
  test.each([
    ['the dummy touches the floor', { onFloor: 1 }, 'dummy-on-floor'],
    ['somebody falls, sits down or leans on a hand', { peopleOnFloor: 1 }, 'catcher-fell'],
    ['its head hits a head', { heads: true }, 'heads-hit'],
    ['the catch is harder than eight times its weight', { load: 8.01 }, 'too-hard'],
    ['an arm goes through a body', { depth: 0.0101 }, 'passed-through'],
    ['the numbers get out of control', { topSpeed: NaN }, 'numbers-broke'],
    ['the depth is not a number', { depth: NaN }, 'passed-through'],
  ] as [string, Partial<TossMeasurement>, string][])('it is over when %s', (_, what, why) => {
    const j = play(1, 6, (t) => (t >= 1 ? what : {}));
    expect(j.failed).toBe(why);
    expect(j.reached).toBeCloseTo(1, 1);
  });
  test('after six seconds the attempt is over', () => {
    const j = new TossJudge(TOSS_LEVELS[1]);
    let steps = 1;
    while (j.step({ ...quiet(), speed: 1 })) steps++;
    expect(steps * TIMESTEP).toBeCloseTo(TOSS_RULES.timeLimit, 6);
  });
});

describe('tossing', () => {
  test('half a metre counts, measured from where the last hand let go', () => {
    expect(play(3, 3, toss(0.505))).toMatchObject({ success: true, reached: 0.5 });
    const low = play(3, 3, toss(0.48));
    expect(low.success).toBe(false);
    expect(low.reached).toBeCloseTo(0.48, 2);
  });
  test('lifting it as high as possible without letting go is not a toss', () => {
    const j = play(4, 6, (t) => ({ at: [0, 0, 1 + Math.min(1.2, t)], speed: t < 1.2 ? 1 : 0 }));
    expect(j.height).toBe(0);
    expect(j.success).toBe(false);
  });
  test('a single finger that stays on it is enough: it has not left the hands', () => {
    expect(play(4, 6, (t) => ({ ...toss(0.8)(t), touched: 1 })).height).toBe(0);
  });
  test('falling onto the arms at the beginning is not a toss, and neither is bouncing off them at once', () => {
    const j = play(4, 6, (t) => (t < 0.3 ? { ...flying, at: [0, 0, 1.5 - t] } : t < 0.4 ? {} : { ...toss(0.8)(t + 0.6) }));
    expect(j.height).toBe(0);
  });
  test('level 3: a toss that comes down out of reach does not count', () => {
    expect(play(3, 3, toss(0.6, 0.29)).success).toBe(true);
    expect(play(3, 3, toss(0.6, 0.32)).failed).toBe('crooked');
  });
  test('level 3: the nearer it comes down to where it was let go, the more points, and a crooked toss earns less (D-119)', () => {
    const at = (aside: number, high = 0.6): number => play(3, 3, toss(high, aside)).landing;
    expect(at(0)).toBeCloseTo(1, 2);
    expect(at(0.15)).toBeCloseTo(0.8, 2);
    expect(at(0.29)).toBeGreaterThan(0.5);
    expect(at(0.32)).toBeLessThan(0.5);
    expect(at(0.6)).toBeCloseTo(0.2, 2);
    expect(at(1.2)).toBeGreaterThan(at(1.5)); // even far away, nearer is better
    expect(at(0, 0.45)).toBe(0); // too low: nothing, however straight
    expect(play(3, 1.3, toss(0.6)).landing).toBe(0); // still in the air
    expect(play(4, 5, toss(0.6)).landing).toBe(0); // from level 4 on, catching it is what counts
    // Two thirds of the points for a perfect toss depend on where it comes down.
    const { flight, land } = TASKS.toss[3]!.weights;
    expect(land! / (flight! * TOSS_LEVELS[3].toss + land!)).toBeCloseTo(2 / 3, 6);
  });
  test('level 4: tossed and caught and held for two seconds, everything in one attempt', () => {
    expect(play(4, 5, toss(0.6)).success).toBe(true);
    expect(play(4, 5, toss(0.4)).success).toBe(false); // held long enough, but too low
    expect(play(4, 5, toss(0.6, 0, { onFloor: 1 }))).toMatchObject({ failed: 'dummy-on-floor', success: false });
    expect(play(4, 1, () => ({})).reached).toBe(0); // holding it before the toss is worth nothing
  });
  test('time in the air is what physics says', () => {
    expect(play(4, 5, toss(0.6)).airtime).toBeCloseTo(2 * Math.sqrt((2 * 0.6) / G), 1);
  });
});

describe('the world', () => {
  let world: TossAttempts;
  const brain = (seed: number): Actor => new Policy(initialParams(new Rng(seed), TOSS_BRAIN), neutralNorm(TOSS_BRAIN.obs), TOSS_BRAIN);
  const always = (moves: Record<number, number>): Actor => {
    const out = new Float64Array(TOSS_MOVES);
    for (const [i, x] of Object.entries(moves)) out[Number(i)] = x;
    return { act: () => out };
  };
  /** Places of shoulders and elbows in the list of movements. */
  const ARMS = { shoulders: [7, 16], elbows: [10, 19] };
  const play = (actor: Actor, seed: number, level: 1 | 2 | 3 | 4) => world.run([actor, actor, actor], seed, { level, weights: TASKS.toss[level]!.weights });
  beforeAll(async () => {
    world = new TossAttempts(await loadMujoco());
  });

  test('nobody is tied to anybody: there is no constraint between bodies at all, and the dummy has no muscles', () => {
    const { model } = world.sim;
    expect(model.neq).toBe(0);
    expect(model.nu).toBe(3 * PERSON_JOINTS.length);
  });
  test('sizes and weights are the ones of the spec', () => {
    world.sim.reset(1, DUMMY.heavy);
    for (const w of [0, 1, 2]) expect(Math.abs(world.sim.weight[w]! / 9.81 - 60)).toBeLessThan(3);
    expect(Math.abs(world.sim.weight[3]! / 9.81 - 45)).toBeLessThan(2.25);
    world.sim.reset(1, DUMMY.light);
    expect(Math.abs(world.sim.weight[3]! / 9.81 - 20)).toBeLessThan(1);
  });
  test('without hands, only gravity: 9.81 m/s² within 2%', () => {
    const { sim, senses } = world;
    sim.reset(4, DUMMY.heavy, 0.8);
    senses.begin();
    // It turns and its limbs swing, but its centre of mass must not care.
    const v = sim.data.qvel as Float64Array;
    v[sim.hipsSpeedAt[3]! + 4] = 2;
    v[sim.hipsSpeedAt[3]! + 2] = 3;
    const speeds: number[] = [];
    for (let i = 0; i < 100; i++) {
      sim.stepOnce();
      senses.measure();
      expect(senses.now.touched).toBe(0);
      speeds.push(senses.speed[2]);
    }
    expect((speeds.at(-1)! - speeds[1]!) / (98 * TIMESTEP)).toBeCloseTo(-9.81, 1);
  });
  test('nobody touches it at the start, and it falls as deep as it should', () => {
    const { sim, senses } = world;
    for (let seed = 0; seed < 25; seed++) {
      sim.reset(seed, DUMMY.light, 0.05);
      senses.begin();
      expect(senses.now.touched).toBe(0);
      expect(senses.now.depth).toBe(0);
      const from = senses.now.at[2];
      while (senses.now.touched === 0) {
        sim.stepOnce();
        senses.measure();
      }
      expect(Math.abs(from - senses.now.at[2] - 0.05)).toBeLessThan(0.02);
    }
  });
  test('whoever lowers the arms catches nothing', () => {
    const [down, straight] = [-1, -1];
    const lazy = always({ [ARMS.shoulders[0]!]: down, [ARMS.shoulders[1]!]: down, [ARMS.elbows[0]!]: straight, [ARMS.elbows[1]!]: straight });
    for (const level of [1, 2] as const) for (const seed of [1, 2, 3]) expect(play(lazy, seed, level).failed).toBe('dummy-on-floor');
  });
  test('the dummy never gains more energy than the muscles have worked', () => {
    const { sim, senses } = world;
    const up = always({ [ARMS.shoulders[0]!]: 1, [ARMS.shoulders[1]!]: 1, [ARMS.elbows[0]!]: 0.2, [ARMS.elbows[1]!]: 0.2 });
    let most = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      sim.reset(seed, DUMMY.light, 0.05);
      senses.begin();
      const energy = (): number => sim.weight[3]! * (senses.now.at[2] + senses.now.speed ** 2 / (2 * 9.81));
      let [least, gain, work] = [energy(), 0, 0];
      for (let i = 0; i < 200; i++) {
        if (i === 40) for (const w of [0, 1, 2]) sim.move(w, up.act(new Float64Array(0)));
        sim.stepOnce();
        senses.measure();
        for (let j = 0; j < sim.speedAt.length; j++) work += Math.max(0, senses.force[j]! * senses.qvel[sim.speedAt[j]!]!) * TIMESTEP;
        least = Math.min(least, energy());
        gain = Math.max(gain, energy() - least);
      }
      expect(gain).toBeLessThan(work);
      most = Math.max(most, gain);
    }
    expect(most).toBeGreaterThan(10); // it has really been lifted, by 5 cm or more
  });
  test('the same start and the same brain give exactly the same attempt', () => {
    const [a, b] = [play(brain(3), 11, 1), play(brain(3), 11, 1)];
    expect(b).toEqual(a);
    expect(play(brain(3), 12, 1).score).not.toBe(a.score);
  });
  test('level 2 is practised from higher and higher: first exactly like level 1, in the end exactly like the test', () => {
    const run = (level: 1 | 2 | 4 | 5, easier?: number) => {
      const r = world.run([always({}), always({}), always({})], 9, { level, weights: TASKS.toss[2]!.weights, free: true, record: true, ...(easier !== undefined && { easier }) });
      return { first: r.frames[0]!, load: r.facts['load'], height: r.frames[0]![world.sim.hipsAt[3]! + 2]!, weight: world.sim.weight[3]! / 9.81 };
    };
    const [one, two] = [run(1), run(2)];
    expect(run(2, 1)).toEqual(one);
    expect(run(2, 0)).toEqual(two);
    expect(two.height - one.height).toBeCloseTo(0.5, 6);
    expect(run(2, 0.3).height - one.height).toBeCloseTo(0.35, 6); // 0.65 m
    // In level 5 it is the weight.
    const [four, five] = [run(4), run(5)];
    expect(run(5, 1)).toEqual(four);
    expect(run(5, 0.5).weight).toBeCloseTo((four.weight + five.weight) / 2, 6);
    expect(run(5, 0.5).height).toBe(five.height);
  });
  test('in a mirror, B sees exactly what A saw', () => {
    const { sim, senses } = world;
    const { data } = sim;
    const fresh = new TossAttempts(world.sim['mj']); // nobody has a random weight yet
    const other = fresh.sim;
    const rng = new Rng(8);
    sim.reset(5, DUMMY.heavy, 0.1);
    const q = Float64Array.from(data.qpos as Float64Array);
    for (const at of sim.angleAt) q[at]! += rng.range(-0.1, 0.1);
    const v = Float64Array.from(data.qvel as Float64Array, () => rng.range(-1, 1));
    const last = Float64Array.from({ length: TOSS_MOVES }, () => rng.range(-1, 1));
    const see = (w: number, pos: Float64Array, speed: Float64Array): number[] => {
      (other.data.qpos as Float64Array).set(pos);
      (other.data.qvel as Float64Array).set(speed);
      world.sim['mj'].mj_forward(other.model, other.data);
      fresh.senses.begin();
      return Array.from(fresh.senses.look(w, last, 1.3, 0.5, 0.2));
    };
    const [mq, mv] = [Float64Array.from(q), Float64Array.from(v)];
    [1, 0, 2, 3].forEach((from, to) => {
      const [a, b] = [sim.hipsAt[from]!, sim.hipsAt[to]!];
      mq.set([q[a]!, -q[a + 1]!, q[a + 2]!, q[a + 3]!, -q[a + 4]!, q[a + 5]!, -q[a + 6]!], b);
      const [c, d] = [sim.hipsSpeedAt[from]!, sim.hipsSpeedAt[to]!];
      mv.set([v[c]!, -v[c + 1]!, v[c + 2]!, -v[c + 3]!, v[c + 4]!, -v[c + 5]!], d);
    });
    const twin = (name: string): string => (name.endsWith('_l') ? name.replace(/l$/, 'r') : name.replace(/_r$/, '_l'));
    [1, 0, 2].forEach((from, to) =>
      PERSON_JOINTS.forEach((j, i) => {
        const k = PERSON_JOINTS.findIndex((x) => x.name === twin(j.name));
        const sign = /^waist_/.test(j.name) ? -1 : 1;
        mq[sim.angleAt[to * PERSON_JOINTS.length + i]!] = sign * q[sim.angleAt[from * PERSON_JOINTS.length + k]!]!;
        mv[sim.speedAt[to * PERSON_JOINTS.length + i]!] = sign * v[sim.speedAt[from * PERSON_JOINTS.length + k]!]!;
      }),
    );
    // The limbs of the dummy, too.
    const at = sim.hipsAt[3]! + 7;
    const dof = sim.hipsSpeedAt[3]! + 6;
    const order = Array.from({ length: DUMMY_JOINTS.length }, (_, i) => (sim['dummyAngles'] as readonly { at: number }[])[i]!.at - at);
    DUMMY_JOINTS.forEach((j, i) => {
      const k = DUMMY_JOINTS.findIndex((x) => x.name === twin(j.name));
      mq[at + order[i]!] = q[at + order[k]!]!;
      mv[dof + order[i]!] = v[dof + order[k]!]!;
    });
    const [a, b] = [see(0, q, v), see(1, mq, mv)];
    a.forEach((x, i) => expect(b[i], `number ${i}`).toBeCloseTo(x, 6));
    expect(senses).toBeDefined();
    fresh.sim.dispose();
  });
});
