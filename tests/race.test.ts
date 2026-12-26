// The three-legged race: the rules, the start, and whether both sides of the pair are treated alike.
import loadMujoco from '@mujoco/mujoco';
import { describe, expect, test } from 'vitest';
import type { Actor } from '../src/sim/attempt.ts';
import { TIMESTEP } from '../src/sim/chairModel.ts';
import { onCircle, sinCos } from '../src/sim/det.ts';
import type { LevelId } from '../src/sim/judge.ts';
import { RACE_BRAIN, RaceAttempts } from '../src/sim/raceAttempt.ts';
import { RACE_LEVELS, RaceJudge, type RaceMeasurement } from '../src/sim/raceJudge.ts';
import { DRIVES, RACE_MOVES } from '../src/sim/raceSim.ts';
import type { Algorithm } from '../src/train/algorithms/common.ts';
import { ALGORITHMS } from '../src/train/algorithms/index.ts';
import { TASKS } from '../src/train/config.ts';
import { Learner } from '../src/train/learner.ts';
import type { Job, JobResult } from '../src/train/rollouts.ts';

const good: RaceMeasurement = {
  x: [0, 0], y: [0.2, -0.2], hip: [0.88, 0.88], up: [0.99, 0.99],
  sole: [0, 0, 0, 0], down: [true, true, true, true], slide: [0, 0, 0, 0],
  otherFloorContacts: 0, pull: 100, overlap: 0.002, topSpeed: 3,
};
const play = (level: LevelId, seconds: number, change: (t: number) => Partial<RaceMeasurement> = () => ({})): RaceJudge => {
  const j = new RaceJudge(RACE_LEVELS[level]);
  for (let i = 1; i <= Math.round(seconds / TIMESTEP); i++) if (!j.step({ ...good, ...change(i * TIMESTEP) })) break;
  return j;
};
/** Free legs up for half a second, then tied legs up for half a second. */
const stepping = (t: number, height = 0.06): Partial<RaceMeasurement> => {
  const free = t % 1 < 0.5;
  return free ? { sole: [height, 0, height, 0], down: [false, true, false, true] } : { sole: [0, height, 0, height], down: [true, false, true, false] };
};
const at = (x: number): [number, number] => [x, x];

describe('the rules', () => {
  test('level 1: both stand for five seconds', () => {
    expect(play(1, 5).success).toBe(true);
    expect(play(1, 5 - TIMESTEP).success).toBe(false);
  });
  test('level 2: ten real steps on the spot, free legs and tied legs in turn', () => {
    expect(play(2, 4.9, stepping).success).toBe(true);
    expect(play(2, 4.4, stepping).reached).toBe(9);
    expect(play(2, 9, (t) => stepping(t, 0.035)).reached).toBe(0); // feet not high enough
    expect(play(2, 9, (t) => ({ ...stepping(t), sole: [0.06, 0, 0, 0] })).reached).toBe(0); // only one of them steps
    expect(play(2, 9, (t) => stepping((t % 0.5) + 0)).reached).toBe(1); // always the same leg
    expect(play(2, 9, (t) => ({ ...stepping(t), x: at(0.06 * t) })).failed).toBe('left-lane'); // walks away
  });
  test('levels 3 to 5: the one behind counts, and both must still be on their feet after the line', () => {
    expect(play(3, 11, (t) => ({ x: at(0.5 * t) })).success).toBe(true);
    expect(play(3, 10.4, (t) => ({ x: at(0.5 * t) })).success).toBe(false); // crossed at 10 s, not long enough ago
    expect(play(3, 11, (t) => ({ x: at(0.5 * t), up: at(t > 10.2 ? 0.8 : 0.99) }))).toMatchObject({ success: false, failed: 'fell-over' });
    expect(play(3, 8, (t) => ({ x: [0.5 * t + 0.3, 0.5 * t] })).reached).toBeCloseTo(4, 2);
    expect(play(5, 14, (t) => ({ x: at(0.8 * t) })).success).toBe(true);
  });
  test('no dragging, no jumping, no sliding', () => {
    expect(play(4, 2, () => ({ x: [1, 0.55] })).failed).toBe('dragged');
    expect(play(4, 2, (t) => (t % 0.5 < 0.15 ? { down: [false, false, true, true] } : {})).failed).toBe('hopped');
    expect(play(5, 2, (t) => (t % 0.5 < 0.15 ? { down: [false, false, true, true] } : {})).failed).toBe(null); // running
    expect(play(5, 2, (t) => (t % 0.7 < 0.3 ? { down: [false, false, true, true] } : {})).failed).toBe('hopped');
    expect(play(4, 1, () => ({ slide: [0, 0, 0.11, 0] })).failed).toBe('slid');
  });
  test('a long pull tears the band, a short jolt does not', () => {
    expect(play(1, 1, () => ({ pull: 450 })).failed).toBe('band-tore');
    expect(play(1, 1, (t) => (t < 0.02 ? { pull: 1200 } : {})).failed).toBe(null);
  });
  test.each([
    ['limb-on-floor', { otherFloorContacts: 1 }],
    ['fell-over', { up: [0.85, 0.99] }],
    ['fell-over', { hip: [0.6, 0.88] }],
    ['fell-over', { up: [NaN, 0.99] }],
    ['left-lane', { y: [0.9, 0.5] }],
    ['passed-through', { overlap: 0.041 }],
    ['numbers-broke', { topSpeed: NaN }],
  ] as const)('%s ends the attempt', (why, bad) => {
    expect(play(4, 1, () => bad as unknown as Partial<RaceMeasurement>).failed).toBe(why);
  });
});

test('sine and cosine are right for any number of turns', () => {
  for (const t of [0, 0.1, 0.125, 0.3, 0.5, 0.77, 1, 12.6, 25.49, -3.2]) {
    const [s, c] = onCircle(t);
    expect(s).toBeCloseTo(Math.sin(2 * Math.PI * t), 10);
    expect(c).toBeCloseTo(Math.cos(2 * Math.PI * t), 10);
  }
  expect(() => sinCos(3)).toThrow();
});

class Watcher implements Actor {
  readonly seen: number[][] = [];
  act(obs: Float64Array): Float64Array {
    this.seen.push([...obs]);
    return new Float64Array(RACE_MOVES);
  }
}

describe('the physics', async () => {
  const mj = await loadMujoco();
  const world = new RaceAttempts(mj);
  const opt = (level: LevelId) => ({ level, weights: TASKS.race[level]!.weights });
  const stand = (): Watcher => new Watcher();

  test('two people of 60 kg with 23 joints each, and every movement has its own joint on both sides', () => {
    const { model } = world.sim;
    expect([model.nq, model.nv, model.nu]).toEqual([60, 58, 46]);
    const used = DRIVES.flat().map((d) => d.joint);
    expect(new Set(used).size).toBe(2 * RACE_MOVES);
  });
  test('both know the same things, each from their own side', () => {
    const [a, b] = [stand(), stand()];
    world.run([a, b], 3, opt(3));
    expect(a.seen[0]).toHaveLength(RACE_BRAIN.obs);
    // Chance makes small differences between the two. Mirrored signs would make big ones.
    const [mine, theirs] = [a.seen[0]!, b.seen[0]!];
    const far = mine.map((x, i) => Math.abs(x - theirs[i]!)).filter((d) => d > 0.4);
    expect(far).toEqual([]);
  });
  test('holding still is not enough to stay on their feet, except in the sling', () => {
    const alone = world.run([stand(), stand()], 1, opt(1));
    expect(alone).toMatchObject({ success: false, failed: 'fell-over' });
    expect(alone.duration).toBeGreaterThan(1);
    expect(world.run([stand(), stand()], 1, { ...opt(1), help: 0.6 })).toMatchObject({ success: true, facts: { help: 0.6 } });
  });
  test('both hear the same "one, two", for as long as they walk', () => {
    const [a, b] = [stand(), stand()];
    const r = world.run([a, b], 1, { ...opt(4), help: 0.6 });
    expect(r.duration).toBe(25);
    const beat = a.seen.map((o) => o.slice(74, 76) as [number, number]);
    expect(b.seen.map((o) => o.slice(74, 76))).toEqual(beat);
    for (const [s, c] of beat) expect(s * s + c * c).toBeCloseTo(1, 9);
    expect(beat[1000]![0]).toBeCloseTo(beat[0]![0], 9); // 20 beats of one second later
    expect(beat[1012]![0]).toBeCloseTo(-beat[987]![0], 9); // half a beat apart
  });
  test('standing still earns less than half of what stepping in time would', () => {
    for (const level of [2, 3, 4, 5] as const) {
      const w = TASKS.race[level]!.weights;
      const r = world.run([stand(), stand()], 1, { ...opt(level), help: 0.6 });
      const best = r.duration * (w['alive']! + w['upright']! + 0.6 * w['rhythm']! + 0.6 * w['step']! + w['speed']!);
      expect(r.score).toBeGreaterThan(0);
      expect(r.score).toBeLessThan(best / 2);
    }
  });
  test('the band holds the two shins together', () => {
    world.run([stand(), stand()], 2, { ...opt(1), help: 0.6 });
    const site = world.sim.data.site_xpos as Float64Array;
    const id = (n: string): number => mj.mj_name2id(world.sim.model, mj.mjtObj.mjOBJ_SITE.value, n);
    const [a, b] = [id('a_band'), id('b_band')];
    expect(Math.hypot(...[0, 1, 2].map((k) => site[3 * a + k]! - site[3 * b + k]!))).toBeLessThan(0.01);
  });
  test('the same seed gives the same attempt, whatever happened before', () => {
    const once = world.run([stand(), stand()], 7, opt(4));
    world.run([stand(), stand()], 8, { ...opt(4), help: 0.3 });
    expect(world.run([stand(), stand()], 7, opt(4))).toEqual(once);
  });
});

describe('the sling', () => {
  /** Practice in which every attempt gets `reached` seconds far. Notes how much help there was in every round. */
  const practise = async (reached: number | ((round: number) => number), rounds: number, algorithm = ALGORITHMS.es, task = TASKS.race[1], what: 'help' | 'easier' = 'help'): Promise<{ l: Learner; helps: (number | undefined)[] }> => {
    const l = new Learner(algorithm, 1, Infinity, undefined, task);
    l.snapshot.counters.nextTest = Infinity;
    const helps: (number | undefined)[] = [];
    const run = async (jobs: Omit<Job, 'id'>[]): Promise<JobResult[]> => {
      helps.push(jobs[0]!.help && what === 'easier' ? NaN : jobs[0]![what]);
      return jobs.map((job, id) => {
        const tries = Array.from({ length: 'train' in job.kind ? job.kind.train.samples.length : 0 }, (_, i) => i);
        const seconds = typeof reached === 'number' ? reached : reached(helps.length - 1);
        const result = { seed: 1, parts: {}, seconds, success: false, failed: null, duration: 1, physicsSteps: 1, maxOverlap: 0, pushes: [], facts: {}, frames: [] };
        return { id, results: tries.map((score) => ({ ...result, score })), obsStats: tries.map(() => new Float64Array(2 * RACE_BRAIN.obs + 1).fill(1)), traces: [] };
      });
    };
    for (let i = 0; i < rounds; i++) await l.advance(run);
    return { l, helps };
  };
  test('carries less as soon as practice goes well, down to nothing', async () => {
    const { l, helps } = await practise(4, 14);
    expect(helps[0]).toBe(0.6);
    expect(helps[1]).toBe(0.55);
    expect(l.help).toBe(0);
    expect(helps.at(-1)).toBe(undefined);
  });
  test('stays as it is while practice goes badly', async () => {
    expect((await practise(3, 5)).l.help).toBe(0.6);
  });
  test('without a sling, practice can begin like the level below and get harder in ten steps, by the same rule', async () => {
    const task = { ...TASKS.race[2], sling: undefined, ramp: { steps: 10, enough: 0.75 } };
    const { l, helps } = await practise(10, 12, ALGORITHMS.es, task, 'easier');
    expect(helps).toEqual([1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, undefined, undefined]);
    expect([l.easier, l.help]).toEqual([0, 0]);
    const slow = (await practise(5, 5, ALGORITHMS.es, task, 'easier')).l;
    expect([slow.easier, slow.help]).toEqual([1, 0]);
  });
  describe('for a way of practising with a single try in every round', () => {
    const single: Algorithm = { ...ALGORITHMS.es, plan: (...a) => [{ ...ALGORITHMS.es.plan(...a)[0]!, kind: { train: { sigma: 0.1, runSeed: 1, generation: 0, seed: 1, samples: [0] } } }], learn: () => undefined };
    test('one lucky try does not shorten it', async () => {
      const { l, helps } = await practise((round) => (round % 8 === 0 ? 5 : 1), 160, single);
      expect(new Set(helps)).toEqual(new Set([0.6]));
      expect(l.help).toBe(0.6);
    });
    test('sixteen good tries in a row shorten it once', async () => {
      const { helps } = await practise(4, 33, single);
      expect(helps.map((h) => helps.indexOf(h)).filter((at, i) => at === i)).toEqual([0, 16, 32]);
      expect([helps[0], helps[16], helps[32]]).toEqual([0.6, 0.55, 0.5]);
    });
  });
});
