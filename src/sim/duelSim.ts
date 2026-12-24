// One person hopping alone, or two in a duel, inside a chalk ring. No rendering, no DOM.
import type { MainModule, MjData, MjModel } from '@mujoco/mujoco';
import { LEN, SLING_AT } from './chairModel.ts';
import { Rng, onCircle } from './det.ts';
import { RING, type Side, duelModelXml, stanceAngles, stanceTargets } from './duelModel.ts';
import { Muscles } from './muscles.ts';
import { PERSON_JOINTS, PERSON_QPOS } from './pairBody.ts';

const RAD = Math.PI / 180;
const JOINTS = PERSON_JOINTS.length;
/** Random differences between attempts. */
export const DUEL_PERTURB = { jointDeg: 2, mass: 0.05, frictionMin: 0.8, frictionMax: 1, turnDeg: 10, place: 0.05 } as const;
/** Physics steps before the start, so that the soles press on the floor. A longer wait tips people over before they may move. */
const SETTLE = 25;

/**
 * The 13 movements a brain decides about, and how far each goes, in degrees: from the stance by so much at -1
 * and at +1. The brain does not think "left" and "right" but "standing leg" and "held leg", so the same brain
 * can hop on either side. The arms are busy holding the ankle. The held leg can only give way a little.
 */
const REACH: readonly (readonly [joint: string, leg: 'stand' | 'held' | '', down: number, up: number])[] = [
  ['waist', '', 20, 20],
  ['waist_lean', '', 18, 18],
  ['waist_turn', '', 25, 25],
  ['hip', 'stand', 25, 60],
  ['hip_out', 'stand', 10, 25],
  ['hip_turn', 'stand', 25, 25],
  ['knee', 'stand', 16, 70],
  ['ankle', 'stand', 45, 28],
  ['ankle_roll', 'stand', 20, 12],
  ['hip', 'held', 25, 20],
  ['hip_out', 'held', 20, 12],
  ['hip_turn', 'held', 20, 3],
  ['knee', 'held', 20, 3],
];
export const DUEL_MOVES = REACH.length;

interface Drive {
  /** Which joint, counted over everybody. */
  joint: number;
  rest: number;
  target: number;
  down: number;
  up: number;
  sign: number;
}
/** What each of the 13 movements moves, for the person with this number who stands on this leg. */
const drives = (who: number, stand: Side): Drive[] =>
  REACH.map(([kind, leg, down, up]) => {
    const side = leg === '' ? '' : `_${(leg === 'stand') === (stand === 'l') ? 'l' : 'r'}`;
    const j = PERSON_JOINTS.findIndex((x) => x.name === kind + side);
    if (j < 0) throw new Error(`no joint ${kind}${side}`);
    const sideways = leg === '' && kind !== 'waist';
    return { joint: who * JOINTS + j, rest: stanceAngles(stand)[j]! * RAD, target: stanceTargets(stand)[j]! * RAD, down: down * RAD, up: up * RAD, sign: sideways && stand === 'r' ? -1 : 1 };
  });

export class DuelSim {
  readonly model: MjModel;
  readonly data: MjData;
  readonly stands: readonly Side[];
  private readonly mj: MainModule;
  readonly drives: readonly (readonly Drive[])[];
  /** For every joint of A, then of B, in actuator order: where its angle and its speed are stored. */
  readonly angleAt: number[];
  readonly speedAt: number[];
  /** Body numbers, for A and for B. */
  readonly pelvis: readonly number[];
  readonly chest: readonly number[];
  readonly head: readonly number[];
  /** The foot they stand on, and the foot they hold. */
  readonly foot: readonly number[];
  readonly held: readonly number[];
  /** Newtons: what everybody weighs in this attempt. */
  readonly weight: number[];
  private readonly nominalMass: Float64Array;
  private readonly nominalInertia: Float64Array;
  private readonly rest: readonly number[];
  private readonly targets: Float64Array;
  private readonly muscles: Muscles;
  private readonly push: { who: number; x: number; y: number } = { who: 0, x: 0, y: 0 };
  private start: Rng | null = null;
  /** Share of the weight that the overhead sling carries. */
  private sling = 0;
  totalSteps = 0;

  constructor(mj: MainModule, stands: readonly Side[] = ['l', 'l']) {
    this.mj = mj;
    this.stands = stands;
    this.model = mj.MjModel.from_xml_string(duelModelXml(stands));
    this.data = new mj.MjData(this.model);
    const { model } = this;
    const body = (name: string): number => {
      const i = mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, name);
      if (i < 0) throw new Error(`model has no "${name}"`);
      return i;
    };
    const everybody = (part: (stand: Side) => string): number[] => stands.map((s, w) => body((w === 0 ? 'a_' : 'b_') + part(s)));
    const joints = Array.from({ length: model.nu }, (_, i) => (model.actuator_trnid as Int32Array)[2 * i] as number);
    this.angleAt = joints.map((j) => (model.jnt_qposadr as Int32Array)[j] as number);
    this.speedAt = joints.map((j) => (model.jnt_dofadr as Int32Array)[j] as number);
    this.pelvis = everybody(() => 'pelvis');
    this.chest = everybody(() => 'chest');
    this.head = everybody(() => 'head');
    this.foot = everybody((s) => `foot_${s}`);
    this.held = everybody((s) => `foot_${s === 'l' ? 'r' : 'l'}`);
    this.weight = stands.map(() => 0);
    this.drives = stands.map((s, w) => drives(w, s));
    this.rest = stands.flatMap(stanceTargets).map((deg) => deg * RAD);
    this.nominalMass = Float64Array.from(model.body_mass as Float64Array);
    this.nominalInertia = Float64Array.from(model.body_inertia as Float64Array);
    this.targets = Float64Array.from(this.rest);
    this.muscles = new Muscles(model, this.data, PERSON_JOINTS, this.speedAt);
  }

  dispose(): void {
    this.data.delete();
    this.model.delete();
  }

  /** Start a new attempt. The same seed always gives the same start. */
  reset(seed: number, help = 0): void {
    const { mj, model, data } = this;
    const rng = new Rng(seed);
    const mass = model.body_mass as Float64Array;
    const inertia = model.body_inertia as Float64Array;
    const p = DUEL_PERTURB;
    this.weight.fill(0);
    for (let b = 1; b < mass.length; b++) {
      const k = rng.range(1 - p.mass, 1 + p.mass);
      mass[b] = (this.nominalMass[b] as number) * k;
      for (let a = 0; a < 3; a++) inertia[3 * b + a] = (this.nominalInertia[3 * b + a] as number) * k;
      this.weight[b < (this.pelvis[1] ?? Infinity) ? 0 : 1]! += (mass[b] as number) * 9.81;
    }
    (model.geom_friction as Float64Array)[0] = rng.range(p.frictionMin, p.frictionMax);
    mj.mj_setConst(model, data);
    mj.mj_resetData(model, data);
    this.start = rng;
    this.takePlaces(help);
    data.time = 0;
  }

  /** Everybody goes to the starting place: at the beginning, and when the referee has separated them. */
  takePlaces(help = 0): void {
    const { mj, model, data, targets, stands } = this;
    const rng = this.start as Rng;
    const p = DUEL_PERTURB;
    const qpos = data.qpos as Float64Array;
    (data.qvel as Float64Array).fill(0);
    (data.qacc_warmstart as Float64Array).fill(0);
    this.push.x = this.push.y = 0;
    stands.forEach((stand, w) => {
      const at = w * PERSON_QPOS;
      qpos[at] = (w === 0 ? -0.5 : 0.5) * RING.apart + rng.range(-p.place, p.place);
      qpos[at + 1] = rng.range(-p.place, p.place);
      qpos[at + 2] = 1;
      const [sin, cos] = onCircle((w * 0.5 + rng.range(-1, 1) * (p.turnDeg / 360)) / 2); // half the angle, as quaternions want it
      qpos[at + 3] = cos;
      qpos[at + 4] = qpos[at + 5] = 0;
      qpos[at + 6] = sin;
      stanceAngles(stand).forEach((deg, i) => {
        qpos[this.angleAt[w * JOINTS + i] as number] = deg * RAD;
        targets[w * JOINTS + i] = (this.rest[w * JOINTS + i] as number) + rng.range(-1, 1) * p.jointDeg * RAD;
      });
    });
    // Down until the soles touch the floor.
    mj.mj_kinematics(model, data);
    stands.forEach((_, w) => (qpos[w * PERSON_QPOS + 2]! -= ((data.xpos as Float64Array)[3 * (this.foot[w] as number) + 2] as number) - LEN.ankleHeight));
    this.sling = help;
    this.advance(SETTLE);
  }

  private advance(steps: number): void {
    const { mj, model, data, push } = this;
    (data.ctrl as Float64Array).set(this.targets);
    const loaded = this.sling > 0 || push.x !== 0 || push.y !== 0;
    for (let i = 0; i < steps; i++) {
      if (loaded) this.pull();
      this.muscles.update();
      mj.mj_step(model, data);
    }
    if (loaded) (data.xfrc_applied as Float64Array).fill(0);
    this.totalSteps += steps;
  }
  /** The sling is fixed between the shoulders and always pulls straight up. A push goes level into the chest. */
  private pull(): void {
    const { xmat, xpos, xipos, xfrc_applied: force } = this.data as unknown as Record<string, Float64Array>;
    this.chest.forEach((c, who) => {
      const f = this.sling * (this.weight[who] as number);
      const dx = xpos![3 * c]! + SLING_AT * xmat![9 * c + 2]! - xipos![3 * c]!;
      const dy = xpos![3 * c + 1]! + SLING_AT * xmat![9 * c + 5]! - xipos![3 * c + 1]!;
      force![6 * c] = who === this.push.who ? this.push.x : 0;
      force![6 * c + 1] = who === this.push.who ? this.push.y : 0;
      force![6 * c + 2] = f;
      force![6 * c + 3] = dy * f;
      force![6 * c + 4] = -dx * f;
    });
  }
  /** Somebody pushes this person's chest during the next steps, in newtons along x and y. */
  pushChest(who: number, x: number, y: number): void {
    Object.assign(this.push, { who, x, y });
  }
  /** One 250 Hz physics step with the current joint targets. */
  stepOnce(): void {
    this.advance(1);
  }

  /** The 13 movements of one person (0 = A, 1 = B), each between -1 and 1. All other joints hold their position. */
  move(who: number, moves: ArrayLike<number>): void {
    (this.drives[who] as readonly Drive[]).forEach((d, i) => {
      const a = Math.max(-1, Math.min(1, moves[i] as number));
      this.targets[d.joint] = d.target + d.sign * a * (a > 0 ? d.up : d.down);
    });
  }

  qposCopy(): Float32Array {
    return Float32Array.from(this.data.qpos as Float64Array);
  }
}
