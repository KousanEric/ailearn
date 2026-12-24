// Two people sitting back to back on the floor. No rendering, no DOM.
import type { MainModule, MjData, MjModel } from '@mujoco/mujoco';
import { BACKS_DEPTHS, BACKS_SENSORS, FLOOR_LEAN, FLOOR_SIT, backsModelXml } from './backsModel.ts';
import { LEN } from './chairModel.ts';
import { Rng, sinCos } from './det.ts';
import { Muscles } from './muscles.ts';
import { PERSON_JOINTS, PERSON_QPOS, PERSON_QVEL } from './pairBody.ts';

const RAD = Math.PI / 180;
/** Random differences between attempts, from the spec. */
export const BACKS_PERTURB = { jointDeg: 3, mass: 0.05, frictionMin: 0.8, frictionMax: 1, kneeMin: 115, kneeMax: 130 } as const;
/** Level 3: one of them is light and one is heavy, in kilograms. Chance decides who. */
export const LIGHT = 54;
export const HEAVY = 66;
/** Linked arms can only move a little: this many degrees from where they are at the start. */
const ARM_REACH = 15;
const SETTLE_STEPS = 125; // 0.5 s, not part of the attempt

const kind = (joint: string): string => joint.replace(/_[lr]$/, '');
const rest = PERSON_JOINTS.map((j) => (FLOOR_SIT[kind(j.name)] ?? 0) * RAD);

export class BacksSim {
  readonly model: MjModel;
  readonly data: MjData;
  private readonly mj: MainModule;
  /** For every joint of A, then of B, in actuator order: where its angle and its speed are stored. */
  readonly angleAt: number[];
  readonly speedAt: number[];
  readonly pelvis: readonly [number, number];
  readonly chest: readonly [number, number];
  /** Left and right foot of A, then of B. */
  readonly feet: readonly number[];
  private readonly nominalMass: Float64Array;
  private readonly nominalInertia: Float64Array;
  private readonly targets: Float64Array;
  private readonly muscles: Muscles;
  totalSteps = 0;

  constructor(mj: MainModule) {
    this.mj = mj;
    this.model = mj.MjModel.from_xml_string(backsModelXml());
    this.data = new mj.MjData(this.model);
    const { model } = this;
    const body = (name: string): number => {
      const i = mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, name);
      if (i < 0) throw new Error(`model has no "${name}"`);
      return i;
    };
    const joints = Array.from({ length: model.nu }, (_, i) => (model.actuator_trnid as Int32Array)[2 * i] as number);
    this.angleAt = joints.map((j) => (model.jnt_qposadr as Int32Array)[j] as number);
    this.speedAt = joints.map((j) => (model.jnt_dofadr as Int32Array)[j] as number);
    this.pelvis = [body('a_pelvis'), body('b_pelvis')];
    this.chest = [body('a_chest'), body('b_chest')];
    this.feet = [body('a_foot_l'), body('a_foot_r'), body('b_foot_l'), body('b_foot_r')];
    this.nominalMass = Float64Array.from(model.body_mass as Float64Array);
    this.nominalInertia = Float64Array.from(model.body_inertia as Float64Array);
    this.targets = new Float64Array(model.nu);
    this.muscles = new Muscles(model, this.data, PERSON_JOINTS, this.speedAt);
  }

  dispose(): void {
    this.data.delete();
    this.model.delete();
  }

  /** Start a new attempt. The same seed always gives the same start. */
  reset(seed: number, unequal = false): void {
    const { mj, model, data, targets } = this;
    const rng = new Rng(seed);
    const mass = model.body_mass as Float64Array;
    const inertia = model.body_inertia as Float64Array;
    const p = BACKS_PERTURB;
    const heavyA = rng.uniform() < 0.5;
    for (let b = 0; b < mass.length; b++) {
      const isA = b < this.pelvis[1];
      const size = unequal ? (isA === heavyA ? HEAVY : LIGHT) / 60 : 1;
      const k = size * rng.range(1 - p.mass, 1 + p.mass);
      mass[b] = (this.nominalMass[b] as number) * k;
      for (let a = 0; a < 3; a++) inertia[3 * b + a] = (this.nominalInertia[3 * b + a] as number) * k;
    }
    (model.geom_friction as Float64Array)[0] = rng.range(p.frictionMin, p.frictionMax);
    mj.mj_setConst(model, data);
    mj.mj_resetData(model, data);
    const qpos = data.qpos as Float64Array;
    for (const who of [0, 1]) {
      const at = who * PERSON_JOINTS.length;
      // Everybody puts the feet at a distance of their own, flat on the floor.
      const knee = rng.range(p.kneeMin, p.kneeMax);
      const reach = LEN.thigh * 2 * sinCos(((180 - knee) / 2) * RAD)[0];
      const down = (0.083 - LEN.ankleHeight) / reach / RAD; // the hips are slightly higher than the ankles
      const legs: Record<string, number> = { knee, hip: 90 + knee / 2 - down - FLOOR_LEAN, ankle: 90 - knee / 2 - down };
      PERSON_JOINTS.forEach((j, i) => {
        const own = legs[kind(j.name)];
        const angle = own === undefined ? (rest[i] as number) : own * RAD;
        qpos[this.angleAt[at + i] as number] = angle;
        targets[at + i] = angle + rng.range(-1, 1) * p.jointDeg * RAD;
      });
    }
    this.advance(SETTLE_STEPS);
    data.time = 0;
  }

  private advance(steps: number): void {
    (this.data.ctrl as Float64Array).set(this.targets);
    for (let i = 0; i < steps; i++) {
      this.muscles.update();
      this.mj.mj_step(this.model, this.data);
    }
    this.totalSteps += steps;
  }
  /** One 250 Hz physics step with the current joint targets. */
  stepOnce(): void {
    this.advance(1);
  }

  /**
   * Movements of one person (0 = A, 1 = B): six numbers between -1 and 1 for waist, hips, knees, ankles,
   * shoulders and elbows. 0 means sitting as at the start, 1 the upper limit of the joint, -1 the lower one.
   * Shoulders and elbows are the exception: linked arms move at most 15 degrees.
   * Left and right do the same. The joints for leaning and turning hold their position.
   */
  move(who: 0 | 1, moves: ArrayLike<number>): void {
    const at = who * PERSON_JOINTS.length;
    PERSON_JOINTS.forEach((j, i) => {
      const r = rest[i] as number;
      let to = r;
      if (i < 11) {
        const a = Math.max(-1, Math.min(1, moves[i === 0 ? 0 : (i + 1) >> 1] as number));
        to = r + (i >= 7 ? a * ARM_REACH * RAD : a > 0 ? a * (j.max * RAD - r) : a * (r - j.min * RAD));
      }
      this.targets[at + i] = to;
    });
  }

  qposCopy(): Float32Array {
    return Float32Array.from(this.data.qpos as Float64Array);
  }
}
export const sensorAt = (name: string): number => {
  const force = BACKS_SENSORS.indexOf(name);
  if (force >= 0) return 4 * force;
  const depth = BACKS_DEPTHS.indexOf(name);
  if (depth < 0) throw new Error(`no sensor ${name}`);
  return 4 * BACKS_SENSORS.length + depth;
};
export { PERSON_QPOS, PERSON_QVEL };
