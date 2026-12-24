// Two people tied together at one leg, on a track. No rendering, no DOM.
import type { MainModule, MjData, MjModel } from '@mujoco/mujoco';
import { LEN, SLING_AT } from './chairModel.ts';
import { Rng } from './det.ts';
import { Muscles } from './muscles.ts';
import { PERSON_JOINTS } from './pairBody.ts';
import { STAND, TIED, raceModelXml } from './raceModel.ts';

const RAD = Math.PI / 180;
const JOINTS = PERSON_JOINTS.length;
const WHO = [0, 1] as const;
/** Random differences between attempts. */
export const RACE_PERTURB = { jointDeg: 3, mass: 0.05, frictionMin: 0.8, frictionMax: 1 } as const;
/** Before the start an overhead sling carries most of the weight, while they find their feet. Not part of the attempt. */
const SETTLE = { steps: 125, sling: 0.7 };

/**
 * The 16 movements a brain decides about, and how far each goes, in degrees: from the standing position by
 * so much at -1 and at +1. The brain does not think "left" and "right" but "free leg" and "tied leg".
 * So the same brain can be on both sides: for one of them everything is mirrored.
 */
const REACH: readonly (readonly [joint: string, leg: 'free' | 'tied' | '', down: number, up: number])[] = [
  ['waist', '', 15, 25],
  ['waist_lean', '', 15, 15],
  ['waist_turn', '', 20, 20],
  ['hip', 'free', 23, 60],
  ['hip', 'tied', 23, 60],
  ['knee', 'free', 16, 80],
  ['knee', 'tied', 16, 80],
  ['ankle', 'free', 35, 25],
  ['ankle', 'tied', 35, 25],
  ['hip_out', 'free', 15, 15],
  ['hip_out', 'tied', 15, 15],
  ['hip_turn', 'free', 15, 15],
  ['hip_turn', 'tied', 15, 15],
  ['ankle_roll', 'free', 15, 15],
  ['ankle_roll', 'tied', 13, 15],
  ['shoulder', 'free', 40, 40],
];
export const RACE_MOVES = REACH.length;
/** Leaning towards the partner is plus for both, and so is turning towards the partner. A's partner is on the right. */
const TOWARDS: Record<string, readonly [number, number]> = { waist_lean: [1, -1], waist_turn: [-1, 1] };

interface Drive {
  /** Which joint, counted over both people. */
  joint: number;
  rest: number;
  down: number;
  up: number;
  sign: number;
}
/** For A and for B: what each of the 16 movements moves. */
export const DRIVES: readonly (readonly Drive[])[] = TIED.map((tied, who) =>
  REACH.map(([kind, leg, down, up]) => {
    const side = leg === '' ? '' : `_${(leg === 'tied') === (tied === 'l') ? 'l' : 'r'}`;
    const j = PERSON_JOINTS.findIndex((x) => x.name === kind + side);
    if (j < 0) throw new Error(`no joint ${kind}${side}`);
    const joint = who * JOINTS + j;
    return { joint, rest: (STAND[joint] as number) * RAD, down: down * RAD, up: up * RAD, sign: TOWARDS[kind]?.[who] ?? 1 };
  }),
);

export class RaceSim {
  readonly model: MjModel;
  readonly data: MjData;
  private readonly mj: MainModule;
  /** For every joint of A, then of B, in actuator order: where its angle and its speed are stored. */
  readonly angleAt: number[];
  readonly speedAt: number[];
  readonly pelvis: readonly [number, number];
  readonly chest: readonly [number, number];
  /** The free foot and the tied foot of A, then of B. */
  readonly feet: readonly number[];
  /** Newtons: what each of the two weighs in this attempt. */
  readonly weight: [number, number] = [0, 0];
  private readonly nominalMass: Float64Array;
  private readonly nominalInertia: Float64Array;
  private readonly targets: Float64Array;
  private readonly muscles: Muscles;
  /** Share of the weight that the overhead sling carries. */
  private sling = 0;
  totalSteps = 0;

  constructor(mj: MainModule) {
    this.mj = mj;
    this.model = mj.MjModel.from_xml_string(raceModelXml());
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
    this.feet = [body('a_foot_l'), body('a_foot_r'), body('b_foot_r'), body('b_foot_l')];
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
  reset(seed: number, help = 0): void {
    const { mj, model, data, targets } = this;
    const rng = new Rng(seed);
    const mass = model.body_mass as Float64Array;
    const inertia = model.body_inertia as Float64Array;
    const p = RACE_PERTURB;
    this.weight.fill(0);
    for (let b = 1; b < mass.length; b++) {
      const k = rng.range(1 - p.mass, 1 + p.mass);
      mass[b] = (this.nominalMass[b] as number) * k;
      for (let a = 0; a < 3; a++) inertia[3 * b + a] = (this.nominalInertia[3 * b + a] as number) * k;
      this.weight[b < this.pelvis[1] ? 0 : 1] += (mass[b] as number) * 9.81;
    }
    (model.geom_friction as Float64Array)[0] = rng.range(p.frictionMin, p.frictionMax);
    mj.mj_setConst(model, data);
    mj.mj_resetData(model, data);
    const qpos = data.qpos as Float64Array;
    STAND.forEach((deg, i) => {
      qpos[this.angleAt[i] as number] = deg * RAD;
      targets[i] = (deg + rng.range(-1, 1) * p.jointDeg) * RAD;
    });
    // Down until the soles touch the floor.
    mj.mj_kinematics(model, data);
    for (const who of WHO) {
      const low = Math.min(...[0, 1].map((k) => (data.xpos as Float64Array)[3 * (this.feet[2 * who + k] as number) + 2] as number)) - LEN.ankleHeight;
      qpos[who * (7 + JOINTS) + 2]! -= low;
    }
    this.sling = SETTLE.sling;
    this.advance(SETTLE.steps);
    data.time = 0;
    this.sling = help;
  }

  private advance(steps: number): void {
    const { mj, model, data } = this;
    (data.ctrl as Float64Array).set(this.targets);
    for (let i = 0; i < steps; i++) {
      if (this.sling > 0) this.pullUp();
      this.muscles.update();
      mj.mj_step(model, data);
    }
    if (this.sling > 0) (data.xfrc_applied as Float64Array).fill(0);
    this.totalSteps += steps;
  }
  /** The sling is fixed between the shoulders and always pulls straight up. Its trolley runs along above them. */
  private pullUp(): void {
    const { xmat, xpos, xipos, xfrc_applied: push } = this.data as unknown as Record<string, Float64Array>;
    for (const who of WHO) {
      const c = this.chest[who];
      const f = this.sling * this.weight[who];
      push![6 * c + 2] = f;
      // It holds the shoulders, not the centre of the chest: that also turns a leaning trunk upright.
      const dx = xpos![3 * c]! + SLING_AT * xmat![9 * c + 2]! - xipos![3 * c]!;
      const dy = xpos![3 * c + 1]! + SLING_AT * xmat![9 * c + 5]! - xipos![3 * c + 1]!;
      push![6 * c + 3] = dy * f;
      push![6 * c + 4] = -dx * f;
    }
  }
  /** One 250 Hz physics step with the current joint targets. */
  stepOnce(): void {
    this.advance(1);
  }

  /** The 16 movements of one person (0 = A, 1 = B), each between -1 and 1. All other joints hold their position. */
  move(who: 0 | 1, moves: ArrayLike<number>): void {
    (DRIVES[who] as readonly Drive[]).forEach((d, i) => {
      const a = Math.max(-1, Math.min(1, moves[i] as number));
      this.targets[d.joint] = d.rest + d.sign * a * (a > 0 ? d.up : d.down);
    });
  }

  qposCopy(): Float32Array {
    return Float32Array.from(this.data.qpos as Float64Array);
  }
}
