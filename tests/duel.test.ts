// The hopping duel: every rule, every loophole that has to be closed, and whether human strength is enough.
import loadMujoco from '@mujoco/mujoco';
import { describe, expect, test } from 'vitest';
import type { Actor } from '../src/sim/attempt.ts';
import { BATTLES } from '../src/sim/battles.ts';
import { TIMESTEP } from '../src/sim/chairModel.ts';
import { DUEL_BRAIN, Duels, HopAttempts, UnsafePoints, marksFor, pushFor, dodged } from '../src/sim/duelAttempt.ts';
import { DUEL_RULES, DuelJudge, HOP_LEVELS, HOP_RULES, HopJudge, type Hopper, type Surroundings, hopper } from '../src/sim/duelJudge.ts';
import { RING } from '../src/sim/duelModel.ts';
import { DUEL_MOVES } from '../src/sim/duelSim.ts';
import { Rng } from '../src/sim/det.ts';
import { Policy, initialParams, neutralNorm } from '../src/sim/policy.ts';

const calm: Surroundings = { overlap: 0.002, topSpeed: 5, touching: false };
type Change = (t: number) => Partial<Hopper>;
type Around = (t: number) => Partial<Surroundings>;
const times = (seconds: number): number[] => Array.from({ length: Math.round(seconds / TIMESTEP) }, (_, i) => i * TIMESTEP);

/** Hopping twice a second: 0.3 s on the floor, 0.2 s in the air, 5 cm high. */
const hopping: Change = (t) => (t % 0.5 < 0.3 ? {} : { down: false, sole: 0.05 });
function alone(level: 1 | 2 | 3 | 4, seconds: number, change: Change = () => ({}), pushOver = Infinity): HopJudge {
  const j = new HopJudge(HOP_LEVELS[level], [0, 0], [[1, 0], [1, 1], [0, 1]]);
  for (const t of times(seconds)) if (!j.step({ ...hopper(), ...change(t) }, calm, pushOver)) break;
  return j;
}
function duel(a: Change, b: Change = () => ({}), around: Around = () => ({}), seconds = 61, limit?: number): { judge: DuelJudge; separated: number[] } {
  const judge = new DuelJudge(limit);
  const separated: number[] = [];
  for (const t of times(seconds)) {
    const said = judge.step([{ ...hopper(), ...a(t) }, { ...hopper(), ...b(t) }], { ...calm, ...around(t) });
    if (said === 'separate') separated.push(t);
    if (said === 'over') break;
  }
  return { judge, separated };
}

describe('the basics', () => {
  test('level 1: five seconds on one leg, on the spot', () => {
    expect(alone(1, 5).success).toBe(true);
    expect(alone(1, 5 - TIMESTEP).success).toBe(false);
    expect(alone(1, 5, () => ({ foot: [0.51, 0] })).failed).toBe('left-spot');
  });
  test('level 2: ten seconds of hopping without a pause', () => {
    expect(alone(2, 11, hopping).success).toBe(true);
    expect(alone(2, 11).reached).toBe(0); // standing still is not hopping
    expect(alone(2, 12, (t) => (t > 5 && t < 6 ? {} : hopping(t))).success).toBe(false); // a rest of a second
    expect(alone(2, 11, (t) => ({ ...hopping(t), ...(t % 0.5 < 0.3 ? {} : { sole: 0.015 }) })).reached).toBe(0); // the foot hardly leaves the floor
    expect(alone(2, 11, (t) => (t % 0.5 < 0.42 ? {} : { down: false, sole: 0.05 })).reached).toBe(0); // too short to be a hop
  });
  test('level 3: three marks in the right order', () => {
    const tour: Change = (t) => ({ foot: t < 2 ? [0, 0] : t < 4 ? [1, 0] : t < 6 ? [1, 1] : [0, 1] });
    expect(alone(3, 7, tour).success).toBe(true);
    expect(alone(3, 5, tour).reached).toBe(2);
    expect(alone(3, 7, (t) => ({ foot: t < 4 ? [1, 1] : [0, 1] })).reached).toBe(0);
    expect(alone(3, 7, (t) => ({ ...tour(t), down: false, sole: 0.1 })).reached).toBe(0); // flying over a mark is not landing on it
  });
  test('level 4: nobody is done before the push is over', () => {
    const tour: Change = (t) => ({ foot: t < 1 ? [1, 0] : t < 2 ? [1, 1] : [0, 1] });
    expect(alone(4, 5, tour, 0.9).success).toBe(false);
    expect(alone(4, 5, tour, 1).success).toBe(true);
  });
  test('the marks are about a metre apart and inside the ring, and the pushes are the same every time', () => {
    for (let seed = 1; seed < 200; seed++) {
      const all = [[-0.75, 0] as [number, number], ...marksFor(seed, [-0.75, 0], 3)];
      all.slice(1).forEach(([x, y], i) => {
        const [px, py] = all[i]!;
        const far = Math.hypot(x - px, y - py);
        expect(far).toBeGreaterThanOrEqual(HOP_RULES.markStep[0] - 1e-9);
        expect(far).toBeLessThanOrEqual(HOP_RULES.markStep[1]);
        expect(Math.hypot(x, y)).toBeLessThanOrEqual(RING.radius - HOP_RULES.markMargin);
      });
      const p = pushFor(seed);
      expect(Math.hypot(p.x, p.y)).toBeGreaterThanOrEqual(HOP_RULES.pushForce[0] - 1e-6);
      expect(p.at).toBeLessThan(HOP_RULES.pushAt[1]);
      expect(pushFor(seed)).toEqual(p);
    }
  });
});

describe('the duel', () => {
  test.each([
    ['held-foot-down', { heldFootDown: true }],
    ['fell', { otherFloorContacts: 1 }],
    ['lost-grip', { grip: [300, 20] }],
    ['left-ring', { nearest: 1.51 }],
    ['slid', { slide: 0.11 }],
    ['head', { headHit: 0.6 }],
  ] as [string, Partial<Hopper>][])('%s: that person has lost', (why, change) => {
    const { judge } = duel((t) => (t > 3 ? change : {}));
    expect(judge.verdict).toMatchObject({ winner: 1, void: null, losses: [why, null] });
    expect(duel(() => ({}), (t) => (t > 3 ? change : {})).judge.verdict).toMatchObject({ winner: 0, losses: [null, why] });
  });
  test('in the air, being outside the ring does not count yet', () => {
    expect(duel(() => ({ nearest: 1.6, down: false, sole: 0.05 }), undefined, undefined, 5).judge.verdict).toBe(null);
  });
  test('a short jolt does not open the hands', () => {
    expect(duel((t) => (t < 0.02 ? { grip: [900, 900] } : {}), undefined, undefined, 5).judge.verdict).toBe(null);
  });
  test('sliding is no way to move, but after a bump it can happen', () => {
    const slides: Change = (t) => (t > 3 && t < 3.2 ? { slide: 0.2 } : {});
    expect(duel(slides).judge.verdict?.losses[0]).toBe('slid');
    expect(duel(slides, undefined, (t) => ({ touching: t > 2.5 && t < 2.6 }), 5).judge.verdict).toBe(null);
  });
  test('both within a tenth of a second is a draw, later is not', () => {
    const falls = (at: number): Change => (t) => (t >= at ? { otherFloorContacts: 1 } : {});
    expect(duel(falls(3), falls(3.09)).judge.verdict).toMatchObject({ winner: null, losses: ['fell', 'fell'] });
    expect(duel(falls(3), falls(3.11)).judge.verdict).toMatchObject({ winner: 1 });
  });
  test('a minute without a loser is a draw, and twenty seconds in a match from before D-111', () => {
    for (const [limit, seconds] of [[undefined, 60], [BATTLES.duel.firstTime, 20]] as const) {
      const { judge } = duel(() => ({}), undefined, undefined, 61, limit);
      expect(judge.verdict).toMatchObject({ winner: null, losses: [null, null] });
      expect(judge.verdict?.seconds).toBeCloseTo(seconds, 6);
    }
    expect(duel((t) => (t > 40 ? { otherFloorContacts: 1 } : {})).judge.verdict).toMatchObject({ winner: 1 });
  });
  test('leaning on each other for two seconds: they are separated', () => {
    const { judge, separated } = duel(() => ({}), undefined, (t) => ({ touching: t > 1 && t < 4 && t % 0.3 > 0.1 }));
    expect(separated).toHaveLength(1);
    expect(separated[0]).toBeGreaterThan(2.9);
    expect(separated[0]).toBeLessThan(3.2);
    expect(judge.separations).toBe(1);
    // Two short bumps are not leaning.
    const bumps = duel(() => ({}), undefined, (t) => ({ touching: (t > 1 && t < 2.5) || (t > 3 && t < 4.5) }));
    expect(bumps.separated).toHaveLength(0);
    expect(bumps.judge.bumps).toBe(2);
  });
  test('if the simulation goes wrong, the match does not count', () => {
    expect(duel(() => ({}), undefined, () => ({ overlap: 0.06 })).judge.verdict).toMatchObject({ winner: null, void: 'passed-through' });
    expect(duel(() => ({}), undefined, () => ({ topSpeed: NaN })).judge.verdict).toMatchObject({ winner: null, void: 'numbers-broke' });
  });
});

describe('the physics', async () => {
  const mj = await loadMujoco();
  const weights = { alive: 1, upright: 0, spot: 0, air: 1, near: 0, mark: 0, slip: 0, jerk: 0, effort: 0 };
  const still: Actor = { act: () => new Float64Array(DUEL_MOVES) };
  const world = new HopAttempts(mj);

  test('nobody can do it by standing still', () => {
    for (let seed = 1; seed < 6; seed++) {
      const r = world.run([still], seed, { level: 1, weights });
      expect(r.success).toBe(false);
      expect(r.seconds).toBeGreaterThan(1.5); // but the start is fair: there is time to react
      expect(r.facts['maxGrip']).toBeLessThan(0.5 * DUEL_RULES.maxGrip);
    }
  });
  test('whoever falls on the way to a mark has earned nothing for the way', () => {
    // Somebody who only leans forward gets closer to the first mark and falls over.
    const lean: Actor = { act: () => Float64Array.from({ length: DUEL_MOVES }, (_, k) => (k === 6 ? -1 : 0.3)) };
    const way = { alive: 0, upright: 0, spot: 0, air: 0, near: 5, mark: 3, slip: 0, jerk: 0, effort: 0 };
    let moved = 0;
    for (let seed = 1; seed < 9; seed++) {
      const points = (weights: Record<string, number>): { heard: number; score: number; failed: string | null } => {
        let heard = 0;
        const r = world.run([lean], seed, { level: 3, weights, witnesses: [{ reward: (x) => (heard += x), end: () => {} }] });
        return { heard, score: r.score, failed: r.failed };
      };
      const [before, now] = [points(way), points({ ...way, steady: 0.5 })];
      moved = Math.max(moved, Math.abs(before.score));
      expect(now.failed).not.toBeNull();
      expect(now.failed).toBe(before.failed); // the rules of the exam are the same, only the points are not
      expect(now.score).toBeCloseTo(0, 9);
      expect(now.heard).toBeCloseTo(now.score, 9); // whoever learns from single movements hears about it, too
    }
    expect(moved).toBeGreaterThan(0.1);
  });
  test('a mark is safe half a second after landing on it, not before', () => {
    const p = new UnsafePoints(0.5);
    expect(p.step(0.3, 2, false)).toBe(0);
    expect(p.step(0.4, 3, true)).toBe(0); // landed on the first mark
    expect(p.lost).toBe(5); // a dive: down now means nothing earned
    expect(p.step(0.88, 1, false)).toBe(0);
    expect(p.lost).toBe(6);
    expect(p.step(0.9, 0.5, false)).toBe(1); // still up: the first mark is paid, and so is the way to it
    expect(p.lost).toBe(1.5); // only the way to the second mark can still be lost
    expect(p.step(1.2, 3.5, true)).toBe(0);
    expect(p.step(1.4, 4, true)).toBe(0); // two marks at once in danger
    expect(p.lost).toBe(9);
    expect(p.step(2, 0, false)).toBe(2);
    expect(p.lost).toBe(0);
  });
  test('hops in a row: a rest begins a new row, and the longest one is kept', () => {
    expect(alone(2, 11, hopping).watch.mostHops).toBeGreaterThanOrEqual(21);
    const rested = alone(2, 12, (t) => (t > 4 && t < 5 ? {} : hopping(t))).watch;
    expect(rested.mostHops).toBeGreaterThanOrEqual(13);
    expect(rested.allHops).toBeGreaterThan(rested.mostHops);
  });
  test('human muscles are strong enough to hop', () => {
    // Crouch, stretch hip, knee and ankle, pull the foot up, land. Found by a search over such movements.
    let n = 0;
    const jump: Actor = {
      act: () => {
        const t = n++ * 0.02;
        const [hip, knee, ankle] = t < 0.26 ? [0.12, 0.45, -0.31] : t < 0.35 ? [-0.74, -0.71, -0.78] : t < 0.47 ? [0.94, 0.99, 0.95] : [0, 0, 0];
        return Float64Array.of(-0.02, -0.325, 0, hip, 0, 0, knee, ankle, 0, 0, 0, 0, 0);
      },
    };
    const r = world.run([jump], 1, { level: 2, weights, record: true });
    expect(r.facts['hops']).toBeGreaterThanOrEqual(1);
    expect(r.seconds).toBeGreaterThan(0.5); // and still on its foot afterwards
  });
  test('standing on the right leg is exactly as hard as standing on the left one', () => {
    const right = new HopAttempts(mj, 'r');
    const seconds = (w: HopAttempts): number => [1, 2, 3, 4, 5, 6].reduce((s, seed) => s + w.run([still], seed, { level: 1, weights }).seconds, 0) / 6;
    expect(Math.abs(seconds(right) - seconds(world))).toBeLessThan(0.35);
  });
  test('the same seed gives the same match, and swapping sides is fair', () => {
    const duels = new Duels(mj);
    const brain = (seed: number): Policy => new Policy(initialParams(new Rng(seed), DUEL_BRAIN), neutralNorm(DUEL_BRAIN.obs), DUEL_BRAIN);
    const once = duels.match([brain(1), brain(2)], 5, { record: true });
    expect(once.void).toBe(null);
    expect(duels.match([brain(1), brain(2)], 5, { record: true })).toEqual(once);
    expect(duels.sim.model.nv).toBe(58);
    // A shorter limit only ends the same match earlier.
    const cut = duels.match([brain(1), brain(2)], 5, { record: true, limit: 0.2 });
    expect(once.seconds).toBeGreaterThan(0.25);
    expect(cut).toMatchObject({ winner: null, losses: [null, null], how: null });
    expect(cut.seconds).toBeCloseTo(0.2, 6);
    expect(cut.frames).toEqual(once.frames.slice(0, cut.frames.length));
  });
});

describe('how a match was won', () => {
  /** Fifty moments a second. The winner is A. Feet: A begins at 0, B begins 1.5 m away. */
  const path = (seconds: number, at: (t: number) => [number, number, number, number]): number[][] => Array.from({ length: Math.round(seconds * 50) + 1 }, (_, i) => at(i / 50));
  const early = (t: number, end: number): number => Math.min(1, t / end);
  test('a charge that misses is a dodge', () => {
    const p = path(1.5, (t) => [0, 0.4 * early(t, 0.8), 1.5 - 0.8 * early(t, 0.9), 0]);
    expect(dodged(p, 0)).toBe(true);
    expect(dodged(p, 1)).toBe(false); // B did not dodge anything
  });
  test('not a dodge: the winner stands still, the loser falls on the spot, or a charge long ago', () => {
    expect(dodged(path(1.5, (t) => [0, 0, 1.5 - 0.8 * early(t, 0.9), 0]), 0)).toBe(false);
    expect(dodged(path(1.5, (t) => [0, 0.4 * early(t, 0.8), 1.5 - 0.3 * early(t, 0.9), 0]), 0)).toBe(false);
    expect(dodged(path(4, (t) => [0, 0.4 * early(t, 0.8), 1.5 - 0.8 * early(t, 0.9), 0]), 0)).toBe(false);
  });
  test('coming closer because the winner comes closer is not a charge', () => {
    expect(dodged(path(1.5, (t) => [0.8 * early(t, 0.9), 0, 1.5, 0]), 0)).toBe(false);
  });
});
