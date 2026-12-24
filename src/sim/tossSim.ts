// Three people and a soft practice dummy that falls onto their arms. No rendering, no DOM.
import type { MainModule, MjData, MjModel } from '@mujoco/mujoco';
import { LEN, SLING_AT } from './chairModel.ts';
import { Rng, sinCos } from './det.ts';
import { Muscles } from './muscles.ts';
import { PERSON_JOINTS, type PersonJoint } from './pairBody.ts';
import { DUMMY, DUMMY_JOINTS, PLACES, TOSS_JOINTS as JOINTS, TOSS_PEOPLE, tossModelXml, tossSensor } from './tossModel.ts';

const RAD = Math.PI / 180;
/** Random differences between attempts. */
export const TOSS_PERTURB = { jointDeg: 2, mass: 0.05, place: 0.02, dummy: 0.03, leanDeg: 5, frictionMin: 0.5, frictionMax: 0.7 } as const;

/**
 * Standing ready with the arms out in front, in degrees. The hips were calculated: the soles are flat and the
 * centre of mass is above the middle of the feet.
 */
const BASE: Record<string, number> = { waist: 5, hip: 14.05, knee: 30, ankle: 15.95, shoulder: 40, elbow: 75 };
/** The back holds the forearms higher and turns them inwards: the shoulders of the dummy are narrower than their own. */
const BACK: Record<string, number> = { waist: 5, hip: 14.42, knee: 30, ankle: 15.58, shoulder: 65, elbow: 70, shoulder_turn: -30 };
/** What the muscles have to do for it, in N·m: without this, everybody would sag at the start. */
const BASE_LOAD: Record<string, number> = { waist: -20.4, hip: -9.8, knee: -13.8, ankle: -17.7, shoulder: 5.7, elbow: 2.1, shoulder_out: 1, shoulder_turn: 0.3 };
const BACK_LOAD: Record<string, number> = { waist: -23.1, hip: -11.1, knee: -13, ankle: -17.7, shoulder: 7, elbow: 1.5, shoulder_out: 0.5, shoulder_turn: 1.1 };
const kindOf = (joint: string): string => joint.replace(/_[lr]$/, '');
const stance = (who: number): number[] => PERSON_JOINTS.map((j) => (who === 2 ? BACK : BASE)[kindOf(j.name)] ?? 0);
/** How far beyond the stance the muscles have to pull for that, in radians. */
const pull = (who: number, joint: PersonJoint): number => ((who === 2 ? BACK_LOAD : BASE_LOAD)[kindOf(joint.name)] ?? 0) / joint.kp;

/**
 * The 20 movements a brain decides about, and how far each goes, in degrees: from the stance by so much at -1 and
 * at +1. A and B are mirror images of each other, so the brain does not think "left" and "right": its first side is
 * the one towards the feet of the dummy. For C, who looks at the dummy from behind its head, it is the left side.
 */
const REACH: readonly (readonly [joint: string, side: 0 | 1 | null, down: number, up: number])[] = [
  ['waist', null, 25, 30],
  ['waist_lean', null, 15, 15],
  ...([0, 1] as const).flatMap((s) => [
    ['hip', s, 28, 70] as const,
    ['knee', s, 28, 75] as const,
    ['ankle', s, 60, 18] as const,
    ['hip_out', s, 15, 20] as const,
    ['ankle_roll', s, 15, 15] as const,
    ['shoulder', s, 60, 125] as const,
    ['shoulder_out', s, 15, 40] as const,
    ['shoulder_turn', s, 60, 60] as const,
    ['elbow', s, 75, 60] as const,
  ]),
];
export const TOSS_MOVES = REACH.length;
/** B is mirrored. */
export const MIRRORED: readonly [1, -1, 1] = [1, -1, 1];
export const SIDES: readonly (readonly ['l' | 'r', 'l' | 'r'])[] = [['l', 'r'], ['r', 'l'], ['l', 'r']];

export interface Drive {
  /** Which joint, counted over everybody. */
  joint: number;
  rest: number;
  target: number;
  down: number;
  up: number;
  sign: number;
}
const drives = (who: number): Drive[] =>
  REACH.map(([kind, side, down, up]) => {
    const j = PERSON_JOINTS.findIndex((x) => x.name === kind + (side === null ? '' : `_${SIDES[who]![side]}`));
    if (j < 0) throw new Error(`no joint ${kind}`);
    const rest = stance(who)[j]! * RAD;
    return { joint: who * JOINTS + j, rest, target: rest + pull(who, PERSON_JOINTS[j]!), down: down * RAD, up: up * RAD, sign: kind === 'waist_lean' ? MIRRORED[who]! : 1 };
  });

/** The trunk of the dummy leans so far against the floor at the start, before chance changes it a little. */
const LEAN = 30;
/** The hips of the dummy are in front of the middle between the bases: then its centre of mass is above their arms. */
const HIPS_AHEAD = 0.07; // m

export class TossSim {
  readonly model: MjModel;
  readonly data: MjData;
  private readonly mj: MainModule;
  readonly drives: readonly (readonly Drive[])[] = [0, 1, 2].map(drives);
  /** For every joint of A, then of B, then of C, in actuator order: where its angle and its speed are stored. */
  readonly angleAt: number[];
  readonly speedAt: number[];
  /** Where the seven numbers of the hips of A, B, C and the dummy begin, and their six speeds. */
  readonly hipsAt: number[];
  readonly hipsSpeedAt: number[];
  /** Body numbers of A, B, C and the dummy. */
  readonly pelvis: readonly number[];
  readonly chest: readonly number[];
  /** Everybody's first foot and second foot, see SIDES. The same for the forearms, where the hands are. */
  readonly feet: readonly (readonly [number, number])[];
  readonly forearms: readonly (readonly [number, number])[];
  /** Newtons: what A, B, C and the dummy weigh in this attempt. */
  readonly weight = [0, 0, 0, 0];
  private readonly nominalMass: Float64Array;
  private readonly nominalInertia: Float64Array;
  private readonly targets: Float64Array;
  readonly muscles: Muscles;
  private readonly dummyAngles: readonly { at: number; rest: number }[];
  private readonly frictionOf: number[];
  private readonly heads: readonly number[];
  private sling = 0;
  totalSteps = 0;

  constructor(mj: MainModule) {
    this.mj = mj;
    this.model = mj.MjModel.from_xml_string(tossModelXml());
    this.data = new mj.MjData(this.model);
    const { model } = this;
    const find = (kind: { value: number }, name: string): number => {
      const i = mj.mj_name2id(model, kind.value, name);
      if (i < 0) throw new Error(`model has no "${name}"`);
      return i;
    };
    const { mjOBJ_BODY: BODY, mjOBJ_JOINT: JOINT } = mj.mjtObj;
    const [qposAt, dofAt] = [model.jnt_qposadr as Int32Array, model.jnt_dofadr as Int32Array];
    const joints = Array.from({ length: model.nu }, (_, i) => (model.actuator_trnid as Int32Array)[2 * i] as number);
    this.angleAt = joints.map((j) => qposAt[j] as number);
    this.speedAt = joints.map((j) => dofAt[j] as number);
    const all = [...TOSS_PEOPLE, 'd_'];
    this.hipsAt = all.map((p) => qposAt[find(JOINT, `${p}free`)] as number);
    this.hipsSpeedAt = all.map((p) => dofAt[find(JOINT, `${p}free`)] as number);
    this.pelvis = all.map((p) => find(BODY, `${p}pelvis`));
    this.chest = all.map((p) => find(BODY, `${p}chest`));
    this.heads = all.map((p) => find(BODY, `${p}head`));
    const pair = (part: string): [number, number][] => TOSS_PEOPLE.map((p, w) => [find(BODY, `${p}${part}_${SIDES[w]![0]}`), find(BODY, `${p}${part}_${SIDES[w]![1]}`)]);
    this.feet = pair('foot');
    this.forearms = pair('forearm');
    this.dummyAngles = DUMMY_JOINTS.map((j) => ({ at: qposAt[find(JOINT, `d_${j.name}`)] as number, rest: j.rest * RAD }));
    const geomBody = model.geom_bodyid as Int32Array;
    this.frictionOf = Array.from(geomBody.keys()).filter((g) => geomBody[g]! >= this.pelvis[3]!);
    this.nominalMass = Float64Array.from(model.body_mass as Float64Array);
    this.nominalInertia = Float64Array.from(model.body_inertia as Float64Array);
    this.targets = new Float64Array(model.nu);
    this.muscles = new Muscles(model, this.data, PERSON_JOINTS, this.speedAt);
  }

  dispose(): void {
    this.data.delete();
    this.model.delete();
  }

  /** Start a new attempt: the dummy is let go `drop` metres above the first arm it will touch. The same seed always gives the same start. */
  reset(seed: number, kilograms: number = DUMMY.heavy, drop = 0.3, help = 0): void {
    const { mj, model, data, targets } = this;
    const rng = new Rng(seed);
    const mass = model.body_mass as Float64Array;
    const inertia = model.body_inertia as Float64Array;
    const p = TOSS_PERTURB;
    this.weight.fill(0);
    let who = 0;
    for (let b = this.pelvis[0]!; b < mass.length; b++) {
      while (who < 3 && b >= this.pelvis[who + 1]!) who++;
      const k = (who === 3 ? kilograms / DUMMY.heavy : 1) * rng.range(1 - p.mass, 1 + p.mass);
      mass[b] = (this.nominalMass[b] as number) * k;
      for (let a = 0; a < 3; a++) inertia[3 * b + a] = (this.nominalInertia[3 * b + a] as number) * k;
      this.weight[who]! += (mass[b] as number) * 9.81;
    }
    const friction = rng.range(p.frictionMin, p.frictionMax);
    for (const g of this.frictionOf) (model.geom_friction as Float64Array)[3 * g] = friction;
    mj.mj_setConst(model, data);
    mj.mj_resetData(model, data);
    const qpos = data.qpos as Float64Array;
    PLACES.forEach(({ x, y, looks }, w) => {
      const at = this.hipsAt[w]!;
      qpos[at] = x + rng.range(-p.place, p.place);
      qpos[at + 1] = y + rng.range(-p.place, p.place);
      qpos[at + 2] = 1;
      const [sin, cos] = sinCos((looks / 2) * RAD);
      qpos.set([cos, 0, 0, sin], at + 3);
      stance(w).forEach((deg, i) => {
        qpos[this.angleAt[w * JOINTS + i]!] = deg * RAD;
        targets[w * JOINTS + i] = deg * RAD + pull(w, PERSON_JOINTS[i]!) + rng.range(-1, 1) * p.jointDeg * RAD;
      });
    });
    for (const j of this.dummyAngles) qpos[j.at] = j.rest;
    const d = this.hipsAt[3]!;
    const waist = this.dummyAngles[0]!.rest;
    const lean = (LEAN + rng.range(-p.leanDeg, p.leanDeg)) * RAD;
    const [sin, cos] = sinCos((lean - waist - Math.PI / 2) / 2);
    qpos.set([HIPS_AHEAD + rng.range(-p.dummy, p.dummy), rng.range(-p.dummy, p.dummy), 2, cos, 0, sin, 0], d);
    mj.mj_kinematics(model, data);
    const xpos = data.xpos as Float64Array;
    const xmat = data.xmat as Float64Array;
    let arms = 0;
    for (let w = 0; w < 3; w++) {
      const down = xpos[3 * this.feet[w]![0] + 2]! - LEN.ankleHeight;
      qpos[this.hipsAt[w]! + 2]! -= down;
      if (w < 2) for (const b of this.forearms[w]!) arms += (xpos[3 * b + 2]! - 0.2 * xmat[9 * b + 8]! - down) / 4;
    }
    // Up from the forearms of the bases until it touches nobody, and then up by the drop.
    (data.ctrl as Float64Array).set(targets);
    const touch = TOSS_PEOPLE.map((p) => tossSensor(`${p}all`));
    qpos[d + 2] = arms;
    do {
      qpos[d + 2]! += 0.01;
      mj.mj_forward(model, data);
    } while (touch.some((i) => (data.sensordata as Float64Array)[i]! > 0));
    qpos[d + 2]! += drop;
    mj.mj_forward(model, data);
    this.sling = help;
    data.time = 0;
  }

  /** The sling carries this share of everybody, also of the dummy, so it falls more slowly. Only for practice. */
  private lift(): void {
    const { xmat, xpos, xipos, xfrc_applied: force } = this.data as unknown as Record<string, Float64Array>;
    this.chest.forEach((c, w) => {
      const f = this.sling * (this.weight[w] as number);
      force![6 * c + 2] = f;
      if (w === 3) return; // the dummy may turn as it likes
      force![6 * c + 3] = (xpos![3 * c + 1]! + SLING_AT * xmat![9 * c + 5]! - xipos![3 * c + 1]!) * f;
      force![6 * c + 4] = -(xpos![3 * c]! + SLING_AT * xmat![9 * c + 2]! - xipos![3 * c]!) * f;
    });
  }
  /** One 250 Hz physics step with the current joint targets. */
  stepOnce(): void {
    (this.data.ctrl as Float64Array).set(this.targets);
    if (this.sling > 0) this.lift();
    this.muscles.update();
    this.mj.mj_step(this.model, this.data);
    this.totalSteps++;
  }

  /** The 20 movements of one person, each between -1 and 1. All other joints hold their position. */
  move(who: number, moves: ArrayLike<number>): void {
    this.drives[who]!.forEach((d, i) => {
      const a = Math.max(-1, Math.min(1, moves[i] as number));
      this.targets[d.joint] = d.target + d.sign * a * (a > 0 ? d.up : d.down);
    });
  }
  /** The heads of A, B, C and the dummy. */
  headAt(w: number): readonly [number, number, number] {
    const x = this.data.xpos as Float64Array;
    const b = 3 * this.heads[w]!;
    return [x[b]!, x[b + 1]!, x[b + 2]!];
  }
  qposCopy(): Float32Array {
    return Float32Array.from(this.data.qpos as Float64Array);
  }
}
