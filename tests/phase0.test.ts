import loadMujoco from '@mujoco/mujoco';
import { Quaternion, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MASS_FRACTION } from '../src/sim/chairModel.ts';
import { ChairSim } from '../src/sim/chairSim.ts';
import { Rng } from '../src/sim/det.ts';
import { describeModel } from '../src/sim/modelInfo.ts';
import { makeSimSpace, readQuat, simToWorld } from '../src/stage/coords.ts';
import { CrowdMember } from '../src/stage/figure.ts';
import { Object3D } from 'three';

let sim: ChairSim;
let mj: Awaited<ReturnType<typeof loadMujoco>>;
beforeAll(async () => {
  mj = await loadMujoco();
  sim = new ChairSim(mj);
});
afterAll(() => sim.dispose());

describe('coordinates', () => {
  it('turns MuJoCo z-up into Three.js y-up the same way for groups and points', () => {
    const group = new Object3D();
    makeSimSpace(group);
    const p = new Vector3(1, 2, 3).applyMatrix4(group.matrixWorld);
    expect(p.distanceTo(simToWorld(1, 2, 3))).toBeLessThan(1e-12);
    expect(simToWorld(0, 0, 1).y).toBe(1);
  });
  it('reads w x y z quaternions', () => {
    const q = readQuat(new Quaternion(), [0.5, 0.1, 0.2, 0.3]);
    expect([q.w, q.x, q.y, q.z]).toEqual([0.5, 0.1, 0.2, 0.3]);
  });
  it('draws every body where MuJoCo says it is', () => {
    const figure = new CrowdMember('chair', describeModel(mj, sim.model));
    sim.reset(3);
    sim.setSymmetricTargets([0.3, 0.8, 1.9, -0.5, 2.2, 1.4]); // a pose far from sitting
    for (let i = 0; i < 40; i++) sim.hold();
    mj.mj_forward(sim.model, sim.data);
    const qpos = sim.qposCopy();
    figure.pose(qpos, qpos, 0);
    figure.root.updateMatrixWorld(true);
    const x = sim.data.xpos as Float64Array;
    for (let b = 1; b < sim.model.nbody; b++) {
      const name = mj.mj_id2name(sim.model, mj.mjtObj.mjOBJ_BODY.value, b);
      const drawn = figure.root.getObjectByName(name)?.getWorldPosition(new Vector3());
      const real = simToWorld(x[3 * b] ?? 0, x[3 * b + 1] ?? 0, x[3 * b + 2] ?? 0);
      expect(drawn?.distanceTo(real), name).toBeLessThan(1e-5);
    }
  });
});

describe('model', () => {
  it('can be pushed, and only as long as the push lasts', () => {
    const placeAfter = (force: number): number => {
      sim.reset(5);
      sim.push(force);
      for (let i = 0; i < 25; i++) sim.stepOnce();
      sim.push(0);
      return (sim.data.subtree_com as Float64Array)[0] ?? NaN; // where person and chair are now
    };
    const still = placeAfter(0);
    expect(placeAfter(30)).toBeGreaterThan(still);
    expect(placeAfter(-30)).toBeLessThan(still);
    sim.push(30);
    sim.reset(5);
    for (let i = 0; i < 25; i++) sim.stepOnce();
    expect((sim.data.subtree_com as Float64Array)[0]).toBe(still); // a new attempt starts without a push
  });
  it('has the masses and joints from the spec', () => {
    const m = MASS_FRACTION;
    const sum = m.headNeck + m.trunk + 2 * (m.upperArm + m.forearm + m.hand + m.thigh + m.shank + m.foot);
    expect(sum).toBeCloseTo(1, 10);
    sim.reset(0, false);
    const total = (sim.model.body_mass as Float64Array).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(65, 6); // 60 kg person + 5 kg chair
    expect(sim.model.nv).toBe(23);
  });
});

describe('repeatability', () => {
  const runOnce = (seed: number): number[] => {
    sim.reset(seed);
    sim.setSymmetricTargets([0.1, 1.2, 0.6, -0.3, 0.9, 0.4]);
    for (let i = 0; i < 100; i++) sim.hold();
    return Array.from(sim.data.qpos as Float64Array);
  };
  it('gives bit-identical results for the same seed, whatever ran before', () => {
    const first = runOnce(11);
    runOnce(12);
    expect(runOnce(11)).toEqual(first);
    const other = new ChairSim(mj);
    other.reset(11);
    other.setSymmetricTargets([0.1, 1.2, 0.6, -0.3, 0.9, 0.4]);
    for (let i = 0; i < 100; i++) other.hold();
    expect(Array.from(other.data.qpos as Float64Array)).toEqual(first);
    other.dispose();
  });
  it('gives different starts for different seeds', () => {
    expect(runOnce(1)).not.toEqual(runOnce(2));
  });
  it('has a fixed random sequence', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const xs = Array.from({ length: 1000 }, () => a.uniform());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b.uniform()));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(xs.reduce((s, x) => s + x, 0) / 1000).toBeCloseTo(0.5, 1);
  });
});
