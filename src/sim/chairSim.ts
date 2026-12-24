// One chair, one person, one physics world. No rendering, no DOM.
import type { MainModule, MjData, MjModel } from '@mujoco/mujoco';
import { Rng, sinCos } from './det.ts';
import {
  ACTIONS,
  CHAIR,
  JOINTS,
  SENSOR_NAMES,
  SENSOR_STRIDE,
  SIT_LEAN,
  SIT_POSE,
  STEPS_PER_ACTION,
  chairModelXml,
} from './chairModel.ts';
import { Muscles } from './muscles.ts';
import { PERSON_JOINTS } from './pairBody.ts';

const RAD = Math.PI / 180;

/** Random differences between attempts, from the spec. */
export const PERTURB = { jointDeg: 3, mass: 0.05, frictionMin: 0.7, frictionMax: 1.0 } as const;

/** Physics steps used to sit down before an attempt starts. They are not part of the attempt. */
const NOMINAL_SETTLE_STEPS = 750; // 3 s, once per ChairSim
const ATTEMPT_SETTLE_STEPS = 125; // 0.5 s, every attempt

export class ChairSim {
  readonly model: MjModel;
  readonly data: MjData;
  private readonly mj: MainModule;
  readonly bodyChair: number;
  readonly bodyPelvis: number;
  private readonly bodyChest: number;
  private readonly geomFloor: number;
  readonly siteFrontL: number;
  readonly siteFrontR: number;
  private readonly nominalMass: Float64Array;
  private readonly nominalInertia: Float64Array;
  private readonly seated: Float64Array;
  private readonly targets: Float64Array;
  readonly muscles: Muscles;
  /** Physics steps since this object was created, settling included. */
  totalSteps = 0;

  constructor(mj: MainModule, contact?: string) {
    this.mj = mj;
    this.model = mj.MjModel.from_xml_string(chairModelXml(contact));
    this.data = new mj.MjData(this.model);
    const id = (kind: number, name: string): number => {
      const i = mj.mj_name2id(this.model, kind, name);
      if (i < 0) throw new Error(`model has no "${name}"`);
      return i;
    };
    const obj = mj.mjtObj;
    this.bodyChair = id(obj.mjOBJ_BODY.value, 'chair');
    this.bodyPelvis = id(obj.mjOBJ_BODY.value, 'pelvis');
    this.bodyChest = id(obj.mjOBJ_BODY.value, 'chest');
    this.geomFloor = id(obj.mjOBJ_GEOM.value, 'floor');
    this.siteFrontL = id(obj.mjOBJ_SITE.value, 'front_l');
    this.siteFrontR = id(obj.mjOBJ_SITE.value, 'front_r');
    this.nominalMass = Float64Array.from(this.model.body_mass as Float64Array);
    this.nominalInertia = Float64Array.from(this.model.body_inertia as Float64Array);
    this.targets = new Float64Array(this.model.nu);
    // Waist to elbows are the first joints of the people in the other events too, with the same strength.
    const joints = PERSON_JOINTS.slice(0, this.model.nu);
    const { actuator_trnid, jnt_dofadr } = this.model as unknown as Record<string, Int32Array>;
    this.muscles = new Muscles(this.model, this.data, joints, joints.map((_, i) => jnt_dofadr![actuator_trnid![2 * i]!]!));
    this.seated = this.findSeatedPose();
  }

  dispose(): void {
    this.data.delete();
    this.model.delete();
  }

  /** Let the person sink onto the seat once, and remember where they come to rest. */
  private findSeatedPose(): Float64Array {
    const { mj, model, data } = this;
    mj.mj_resetData(model, data);
    const qpos = data.qpos as Float64Array;
    // Pelvis: free joint 1, qpos 7..13. Lean back = negative turn about +y.
    const [sin, cos] = sinCos((-SIT_LEAN * RAD) / 2);
    qpos[10] = cos;
    qpos[12] = sin;
    this.setPoseTargets(SIT_POSE);
    for (let i = 0; i < model.nu; i++) qpos[14 + this.jointOfActuator(i)] = this.targets[i] ?? 0;
    this.advance(NOMINAL_SETTLE_STEPS);
    return Float64Array.from(data.qpos as Float64Array);
  }

  /** Index of an actuator's joint among the 11 body joints. */
  private jointOfActuator(actuator: number): number {
    const joint = (this.model.actuator_trnid as Int32Array)[actuator * 2] ?? 0;
    return ((this.model.jnt_qposadr as Int32Array)[joint] ?? 0) - 14;
  }

  private setPoseTargets(pose: Record<string, number>): void {
    this.targets[0] = (pose['waist'] ?? 0) * RAD;
    for (let k = 1; k < ACTIONS.length; k++) {
      const angle = (pose[ACTIONS[k] as string] ?? 0) * RAD;
      this.targets[2 * k - 1] = angle;
      this.targets[2 * k] = angle;
    }
  }

  private advance(steps: number): void {
    (this.data.ctrl as Float64Array).set(this.targets);
    for (let i = 0; i < steps; i++) {
      this.muscles.update();
      this.mj.mj_step(this.model, this.data);
    }
    this.totalSteps += steps;
  }

  /**
   * Start a new attempt. The same seed always gives the same start.
   * The person begins in the seated pose and moves into a slightly different one
   * during the settle time: setting joint angles directly would push feet into the floor.
   */
  reset(seed: number, perturb = true): void {
    const { mj, model, data } = this;
    const rng = new Rng(seed);
    const mass = model.body_mass as Float64Array;
    const inertia = model.body_inertia as Float64Array;
    for (let b = 0; b < mass.length; b++) {
      const k = perturb ? rng.range(1 - PERTURB.mass, 1 + PERTURB.mass) : 1;
      mass[b] = (this.nominalMass[b] ?? 0) * k;
      for (let a = 0; a < 3; a++) inertia[3 * b + a] = (this.nominalInertia[3 * b + a] ?? 0) * k;
    }
    (model.geom_friction as Float64Array)[3 * this.geomFloor] = perturb
      ? rng.range(PERTURB.frictionMin, PERTURB.frictionMax)
      : 0.85;
    mj.mj_setConst(model, data);
    mj.mj_resetData(model, data);
    (data.qpos as Float64Array).set(this.seated);
    this.setPoseTargets(SIT_POSE);
    if (perturb) {
      for (let i = 0; i < this.targets.length; i++) {
        this.targets[i] = (this.targets[i] ?? 0) + rng.range(-1, 1) * PERTURB.jointDeg * RAD;
      }
    }
    this.advance(ATTEMPT_SETTLE_STEPS);
    data.time = 0;
  }

  /**
   * Diagnostics only: turn person and chair together, as one rigid block, around the
   * line where the back legs touch the floor. Everything starts at rest.
   */
  tiltRigidly(deg: number): void {
    const [s, c] = sinCos((-deg * RAD) / 2); // leaning back = negative turn about +y
    const cos = c * c - s * s;
    const sin = 2 * c * s;
    const pivotZ = CHAIR.legRadius;
    const q = this.data.qpos as Float64Array;
    const pivotX = q[0] ?? 0;
    for (const at of [0, 7]) {
      const x = (q[at] ?? 0) - pivotX;
      const z = (q[at + 2] ?? 0) - pivotZ;
      q[at] = pivotX + cos * x + sin * z;
      q[at + 2] = pivotZ - sin * x + cos * z;
      const [w = 1, i = 0, j = 0, k = 0] = q.slice(at + 3, at + 7);
      q.set([c * w - s * j, c * i + s * k, c * j + s * w, c * k - s * i], at + 3);
    }
    (this.data.qvel as Float64Array).fill(0);
    this.mj.mj_forward(this.model, this.data);
  }

  /** One 250 Hz physics step with the current joint targets. */
  stepOnce(): void {
    this.advance(1);
  }

  /** Push against the chest until told otherwise, in newtons. Plus is forwards. */
  push(force: number): void {
    (this.data.xfrc_applied as Float64Array)[6 * this.bodyChest] = force;
  }

  /** One 50 Hz control step that keeps the current joint targets. */
  hold(): void {
    this.advance(STEPS_PER_ACTION);
  }

  /** Set all 11 joint targets (radians, actuator order). The caller keeps them inside the joint ranges. */
  setTargets(angles: ArrayLike<number>): void {
    this.targets.set(angles);
  }

  /** Set the 6 symmetric targets (radians), clipped to the joint ranges. */
  setSymmetricTargets(angles: ArrayLike<number>): void {
    for (let k = 0; k < ACTIONS.length; k++) {
      const spec = JOINTS[ACTIONS[k] as keyof typeof JOINTS];
      const a = Math.min(spec.max * RAD, Math.max(spec.min * RAD, angles[k] ?? 0));
      if (k === 0) this.targets[0] = a;
      else {
        this.targets[2 * k - 1] = a;
        this.targets[2 * k] = a;
      }
    }
  }

  qposCopy(): Float32Array {
    return Float32Array.from(this.data.qpos as Float64Array);
  }

  /** sin(tilt): 0 upright, positive = leaning back. Used by the judge (no atan2 needed). */
  chairTiltSin(): number {
    return (this.data.xmat as Float64Array)[9 * this.bodyChair + 6] ?? 0;
  }

  /** For display only. */
  chairTiltDeg(): number {
    return Math.asin(Math.max(-1, Math.min(1, this.chairTiltSin()))) / RAD;
  }

  /** Clearance of the lower front chair leg above the floor, metres. */
  frontLegHeight(): number {
    const p = this.data.site_xpos as Float64Array;
    return Math.min(p[3 * this.siteFrontL + 2] ?? 0, p[3 * this.siteFrontR + 2] ?? 0);
  }

  pelvisPosition(): [number, number, number] {
    const p = this.data.xpos as Float64Array;
    const i = 3 * this.bodyPelvis;
    return [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0];
  }

  /** Centre of mass of person and chair together. */
  centreOfMass(): [number, number, number] {
    const c = this.data.subtree_com as Float64Array;
    return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
  }

  /** Contact readings by name: number of contact points and net force (N). */
  contact(name: string): { found: number; force: number } {
    const at = SENSOR_NAMES.indexOf(name) * SENSOR_STRIDE;
    if (at < 0) throw new Error(`no contact sensor "${name}"`);
    const s = this.data.sensordata as Float64Array;
    const [found = 0, x = 0, y = 0, z = 0] = s.subarray(at, at + SENSOR_STRIDE);
    return { found, force: Math.sqrt(x * x + y * y + z * z) };
  }

  /** Deepest overlap between any two touching parts, metres. Slow (copies contacts): checks only. */
  deepestOverlap(): number {
    const contacts = this.data.contact;
    let deepest = 0;
    for (let i = 0; i < contacts.size(); i++) {
      const c = contacts.get(i);
      if (!c) continue;
      deepest = Math.max(deepest, -c.dist);
      c.delete();
    }
    contacts.delete();
    return deepest;
  }

  isFinite(): boolean {
    for (const v of this.data.qpos as Float64Array) if (!Number.isFinite(v)) return false;
    return true;
  }
}
