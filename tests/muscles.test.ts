// Are the figures as strong as people, and no stronger?
import loadMujoco from '@mujoco/mujoco';
import { describe, expect, test } from 'vitest';
import { LEN } from '../src/sim/chairModel.ts';
import { ChairSim } from '../src/sim/chairSim.ts';
import { MUSCLE_RULE, Muscles, strengthLeft } from '../src/sim/muscles.ts';
import { PERSON_JOINTS, personActuators, personXml } from '../src/sim/pairBody.ts';

describe('strength falls with speed', () => {
  test('exactly as in the study: 75% and 50% at the two measured speeds, everything at rest', () => {
    for (const curve of [[1.573, 3.177], [1.455, 3.788], [0.925, 3.334]] as const) {
      expect(strengthLeft(0, curve)).toBe(1);
      expect(strengthLeft(curve[0], curve)).toBeCloseTo(0.75, 9);
      expect(strengthLeft(curve[1], curve)).toBeCloseTo(0.5, 9);
    }
  });
  test('faster is never stronger, strength never turns around, and braking keeps all of it', () => {
    for (const [, ...curves] of JSON.parse(MUSCLE_RULE) as [string, [number, number], [number, number]][])
      for (const curve of curves) {
        expect(strengthLeft(-5, curve)).toBe(1);
        let before = 1;
        for (let v = 0.1; v < 60; v += 0.1) {
          const now = strengthLeft(v, curve);
          expect(now).toBeLessThanOrEqual(before);
          expect(now).toBeGreaterThanOrEqual(0);
          before = now;
        }
      }
  });
});

interface Jump {
  /** Degrees. */
  squat: Record<string, number>;
  /** Where every joint stretches to, and when (s). */
  stretch: Record<string, readonly [to: number, at: number]>;
}
// The best of several searches, one for each kind of muscles.
const HUMAN: Jump = { squat: { knee: 96.2, ankle: 31.48, waist: 27.2, hip: 131.33 }, stretch: { hip: [-10.1, 0.002], knee: [0, 0.27], ankle: [-45, 0.106], waist: [-13.6, 0.008] } };
const TIRELESS: Jump = { squat: { knee: 120, ankle: 24.56, waist: 39.5, hip: 134.99 }, stretch: { hip: [-13.2, 0.082], knee: [0, 0.145], ankle: [-45, 0.279], waist: [-10.2, 0.122] } };
test('from a squat this body jumps as high as people do, not higher', async () => {
  // The best jump that a search found, with the arms still: 28 cm. Of 960 students, who also had a run-down and an arm
  // swing, the women reached 37 +- 11 cm and the men 53 +- 14 cm (Morassutti and others, Biomedical Human Kinetics 17,
  // 2025). Without the rule above the search reached 87 cm.
  const mj = await loadMujoco();
  const model = mj.MjModel.from_xml_string(`<mujoco><compiler angle="degree" autolimits="true"/>
    <option timestep="0.004" integrator="implicitfast" cone="elliptic" impratio="100" iterations="20" ls_iterations="20"/>
    <worldbody><geom name="floor" type="plane" size="10 10 0.1" contype="1" conaffinity="0" friction="0.9 0.005 0.0001" solref="0.01 1" priority="1"/>
    ${personXml({ prefix: '', place: 'pos="0 0 1"', trunk: [2, 1], limbs: [2, 1] })}</worldbody><actuator>${personActuators('')}</actuator></mujoco>`);
  const data = new mj.MjData(model);
  const RAD = Math.PI / 180;
  const joints = PERSON_JOINTS.map((_, i) => (model.actuator_trnid as Int32Array)[2 * i]!);
  const muscles = new Muscles(model, data, PERSON_JOINTS, joints.map((j) => (model.jnt_dofadr as Int32Array)[j]!));
  const foot = mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, 'foot_l');
  const height = (): number => (data.subtree_com as Float64Array)[2]!;
  const kind = (name: string): string => name.replace(/_[lr]$/, '');
  const pose = (angles: Record<string, number>): void => {
    mj.mj_resetData(model, data);
    const q = data.qpos as Float64Array;
    PERSON_JOINTS.forEach((j, i) => (q[(model.jnt_qposadr as Int32Array)[joints[i]!]!] = (angles[kind(j.name)] ?? 0) * RAD));
    const lean = ((angles['hip'] ?? 0) - (angles['knee'] ?? 0) + (angles['ankle'] ?? 0)) * RAD; // soles flat
    q.set([0, 0, 1, Math.cos(lean / 2), 0, Math.sin(lean / 2), 0]);
    mj.mj_kinematics(model, data);
    q[2]! -= (data.xpos as Float64Array)[3 * foot + 2]! - LEN.ankleHeight;
    mj.mj_forward(model, data);
  };
  const jump = ({ squat, stretch }: Jump, limited: boolean): number => {
    pose({});
    const standing = height();
    pose(squat);
    let top = 0;
    for (let s = 0; s < 260; s++) {
      PERSON_JOINTS.forEach((j, i) => {
        const [to, at] = stretch[kind(j.name)] ?? [0, Infinity];
        (data.ctrl as Float64Array)[i] = (s * 0.004 >= at ? to : (squat[kind(j.name)] ?? 0)) * RAD;
      });
      if (limited) muscles.update();
      mj.mj_step(model, data);
      top = Math.max(top, height() - standing);
    }
    return top;
  };
  const human = jump(HUMAN, true);
  expect(human).toBeGreaterThan(0.2);
  expect(human).toBeLessThan(0.37);
  expect(jump(TIRELESS, false)).toBeGreaterThan(0.65);
});

test('the person on the chair has the same muscles', async () => {
  const sim = new ChairSim(await loadMujoco());
  const nominal = PERSON_JOINTS.slice(0, sim.model.nu).flatMap((j) => [-j.neg, j.pos]);
  const limits = (): number[] => Array.from(sim.model.actuator_forcerange as Float64Array);
  (sim.data.qvel as Float64Array).fill(0);
  sim.muscles.update();
  expect(limits()).toEqual(nominal);
  (sim.data.qvel as Float64Array).fill(3);
  sim.muscles.update();
  limits().forEach((x, i) => (i % 2 ? expect(x).toBeLessThan(0.7 * nominal[i]!) : expect(x).toBe(nominal[i])));
});
