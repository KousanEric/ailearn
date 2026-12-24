// "Back to back": the rules, and whether human strength is enough for the task.
import loadMujoco from '@mujoco/mujoco';
import { describe, expect, test } from 'vitest';
import type { Actor } from '../src/sim/attempt.ts';
import { BacksAttempts } from '../src/sim/backsAttempt.ts';
import { BACKS_LEVELS, BACKS_RULES, BacksJudge, type BacksMeasurement } from '../src/sim/backsJudge.ts';
import { FLOOR_LEAN, FLOOR_SIT } from '../src/sim/backsModel.ts';
import { BacksSim } from '../src/sim/backsSim.ts';
import { LEN, TIMESTEP } from '../src/sim/chairModel.ts';
import { PERSON_JOINTS } from '../src/sim/pairBody.ts';
import { TASKS } from '../src/train/config.ts';

const good: BacksMeasurement = { hip: [0.8, 0.8], bottom: [0.72, 0.72], up: [0.99, 0.99], otherFloorContacts: 0, backsTouch: true, pull: [40, 40], overlap: 0.002, topSpeed: 3 };
const play = (level: 1 | 2 | 3, seconds: number, change: (t: number) => Partial<BacksMeasurement> = () => ({})): BacksJudge => {
  const j = new BacksJudge(BACKS_LEVELS[level]);
  for (let i = 0; i < Math.round(seconds / TIMESTEP); i++) if (!j.step({ ...good, ...change(i * TIMESTEP) })) break;
  return j;
};

describe('the rules', () => {
  test('level 1: both bottoms 15 cm off the floor for one second', () => {
    expect(play(1, 1).success).toBe(true);
    expect(play(1, 1 - TIMESTEP).success).toBe(false);
    expect(play(1, 5, () => ({ hip: [0.23, 0.23], bottom: [0.16, 0.149] })).seconds).toBe(0); // the lower one counts
  });
  test.each([2, 3] as const)('level %i: standing upright for three seconds', (level) => {
    expect(play(level, 3).success).toBe(true);
    expect(play(level, 3 - TIMESTEP).success).toBe(false);
    expect(play(level, 5, () => ({ hip: [0.8, 0.765] })).seconds).toBe(0);
    expect(play(level, 5, () => ({ up: [0.93, 0.99] })).seconds).toBe(0); // 21.6 degrees
  });
  test('one bad moment starts the clock again', () => {
    const j = play(2, 5.9, (t) => (Math.abs(t - 2.9) < TIMESTEP / 2 ? { hip: [0.76, 0.8] } : {}));
    expect(j.success).toBe(false);
    expect(j.seconds).toBeCloseTo(3, 1);
  });
  test('nobody may pull the other one up', () => {
    expect(play(1, 2, () => ({ hip: [0.6, 0.34] })).failed).toBe('one-ahead');
    expect(play(1, 2, () => ({ hip: [0.6, 0.36] })).failed).toBe(null);
  });
  test('low down, the backs must stay together; higher up they may part', () => {
    const low = { hip: [0.4, 0.4] as [number, number], backsTouch: false };
    expect(play(1, 2, () => low).failed).toBe('backs-apart');
    expect(play(1, 2, (t) => (t < 0.45 ? low : {})).failed).toBe(null);
    expect(play(2, 3, (t) => (t > 0.1 ? { backsTouch: false } : {})).success).toBe(true);
  });
  test('a long pull opens the arms, a short jolt does not', () => {
    expect(play(1, 1, () => ({ pull: [300, 20] })).failed).toBe('let-go');
    expect(play(1, 1, () => ({ pull: [240, 240] })).failed).toBe(null);
    expect(play(1, 1, (t) => (t < 0.02 ? { pull: [900, 20] } : {})).failed).toBe(null);
  });
  test.each([
    ['limb-on-floor', { otherFloorContacts: 1 }],
    ['fell-over', { up: [0.49, 0.99] }],
    ['fell-over', { up: [NaN, 0.99] }],
    ['passed-through', { overlap: 0.041 }],
    ['numbers-broke', { topSpeed: NaN }],
  ] as const)('%s ends the attempt', (why, bad) => {
    expect(play(1, 1, () => bad as Partial<BacksMeasurement>).failed).toBe(why);
  });
});

/** Not an AI: a written-down movement that shows the task can be done. Never shown on any page. */
class Script implements Actor {
  private t = 0;
  private readonly out = new Float64Array(11);
  act(): Float64Array {
    const [thigh, shank, R] = [LEN.thigh, LEN.shank, Math.PI / 180];
    const s = Math.min(1, this.t / 2);
    this.t += 0.02;
    const k = s * s * (3 - 2 * s);
    const [dx, dz] = [0.545 - (0.142 - 0.02 * k), 0.083 + k * 0.737 - 0.066];
    const l = Math.min(0.832, Math.hypot(dx, dz));
    const rise = Math.acos((thigh ** 2 + l ** 2 - shank ** 2) / (2 * thigh * l)) - Math.atan2(dz, dx);
    const push = 14 * (1 - 0.6 * k);
    const pose: Record<string, number> = {
      waist: 24 * (1 - k),
      hip: 90 + rise / R - FLOOR_LEAN * (1 - k) - push,
      knee: 180 - Math.acos((thigh ** 2 + shank ** 2 - l ** 2) / (2 * thigh * shank)) / R - push,
      ankle: Math.atan2(thigh * Math.cos(rise) - dx, dz + thigh * Math.sin(rise)) / R,
      shoulder: FLOOR_SIT['shoulder']!,
      elbow: FLOOR_SIT['elbow']!,
    };
    Object.entries(pose).forEach(([name, to], i) => {
      const j = PERSON_JOINTS.find((x) => x.name.replace(/_l$/, '') === name)!;
      const d = to - FLOOR_SIT[name]!;
      this.out[i] = d > 0 ? d / (j.max - FLOOR_SIT[name]!) : d / (FLOOR_SIT[name]! - j.min);
    });
    return this.out;
  }
}
const nothing: Actor = { act: () => new Float64Array(11) };

describe('the physics', async () => {
  const mj = await loadMujoco();
  const world = new BacksAttempts(mj);
  const opt = { level: 1, weights: TASKS.backs[1].weights } as const;

  test('two people of 60 kg with 23 joints each', () => {
    const { model } = world.sim;
    expect([model.nq, model.nv, model.nu]).toEqual([60, 58, 46]);
    const sim = new BacksSim(mj);
    expect((sim.model.body_mass as Float64Array).reduce((a, b) => a + b, 0)).toBeCloseTo(120, 6);
    sim.dispose();
  });
  test('together they can get up with human strength', () => {
    const r = world.run([new Script(), new Script()], 1, opt);
    expect(r).toMatchObject({ success: true, seconds: 1 });
    expect(r.facts['shareA']).toBeGreaterThan(0.45);
    expect(r.facts['shareA']).toBeLessThan(0.55);
  });
  test('one alone cannot, and sitting there earns next to nothing', () => {
    const alone = world.run([new Script(), nothing], 1, opt);
    expect(alone.seconds).toBe(0);
    expect(alone.facts['topHip']).toBeLessThan(0.1);
    const still = world.run([nothing, nothing], 1, opt);
    expect(still.failed).toBe(null);
    expect(still.score).toBeLessThan(1.5);
    expect(world.run([new Script(), new Script()], 1, { ...opt, stopOnSuccess: true }).score).toBeGreaterThan(3 * still.score);
  });
  test('the same seed gives the same attempt, another one a different one', () => {
    const once = world.run([new Script(), new Script()], 1, opt);
    expect(world.run([new Script(), new Script()], 1, opt)).toEqual(once);
    expect(world.run([new Script(), new Script()], 3, opt).score).not.toBe(once.score);
  });
  test('level 3: one is light and one is heavy', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 9; seed++) {
      world.sim.reset(seed, true);
      const m = world.sim.model.body_mass as Float64Array;
      const half = world.sim.pelvis[1];
      const [a, b] = [m.slice(0, half), m.slice(half)].map((x) => x.reduce((s, y) => s + y, 0)) as [number, number];
      expect(Math.min(a, b)).toBeLessThan(57);
      expect(Math.max(a, b)).toBeGreaterThan(63);
      seen.add(a > b ? 'A' : 'B');
    }
    expect(seen.size).toBe(2);
  });
  test('rules used by the test match the ones in the spec', () => {
    expect(BACKS_RULES.standingHip).toBe(0.77);
    expect(Math.acos(BACKS_RULES.uprightCos) * (180 / Math.PI)).toBeCloseTo(20, 6);
  });
});
