// One person practising on the log, or two in a duel. No rendering, no DOM.
import type { MainModule, MjData, MjModel } from '@mujoco/mujoco';
import { LEN, SLING_AT, TIMESTEP } from './chairModel.ts';
import { Rng, onCircle } from './det.ts';
import { Muscles } from './muscles.ts';
import { PERSON_JOINTS, PERSON_QPOS, PERSON_QVEL } from './pairBody.ts';
import { FINER, INNER, LOG, LOG_TOP, type Place, ROLL_STANCE, ROLL_TARGETS, rollModelXml } from './rollModel.ts';

const RAD = Math.PI / 180;
const JOINTS = PERSON_JOINTS.length;
const FOOT_MIDDLE = LEN.foot * 0.24;
/** Random differences between attempts. */
export const ROLL_PERTURB = { jointDeg: 2, mass: 0.05, frictionMin: 1, frictionMax: 1.2, turnDeg: 4, place: 0.05, ahead: 0.01 } as const;
/** Physics steps with a locked log before the start, so that the soles press on it. */
const SETTLE = 25;
/** So strong are the brake and the motor of the training log: people cannot turn it against them. */
const LOCK = 1e6;
const MOTOR = 5000; // N·m·s/rad

/** How the log behaves. `drag`: its bearings, N·m·s/rad. `motor`: the speed it is driven at, rad/s, at this time. */
export type LogKind = { drag: number } | 'locked' | { motor: (seconds: number) => number };

/**
 * The 19 movements a brain decides about, and how far each goes, in degrees: from the stance by so much at -1 and
 * at +1. The brain does not think "left" and "right" but "inner" and "outer": inner is next to the middle line.
 * So the same brain can stand at both ends of the log.
 */
const REACH: readonly (readonly [joint: string, side: 'inner' | 'outer' | '', down: number, up: number])[] = [
  ['waist', '', 25, 25],
  ['waist_lean', '', 18, 18],
  ['waist_turn', '', 20, 20],
  ...(['inner', 'outer'] as const).flatMap((s) => [
    ['hip', s, 25, 55] as const,
    ['knee', s, 28, 65] as const,
    ['ankle', s, 45, 18] as const,
    ['hip_out', s, 15, 20] as const,
    ['ankle_roll', s, 13, 20] as const,
    ['hip_turn', s, 12, 12] as const,
    ['shoulder', s, 50, 60] as const,
    ['shoulder_out', s, 30, 65] as const,
  ]),
];
export const ROLL_MOVES = REACH.length;
/** Leaning towards the middle line is plus for both, and so is turning towards it. */
const TOWARDS: Record<string, readonly [number, number]> = { waist_lean: [1, -1], waist_turn: [-1, 1] };

export interface Drive {
  /** Which joint, counted over everybody. */
  joint: number;
  rest: number;
  target: number;
  down: number;
  up: number;
  sign: number;
}
const drives = (who: number, place: Place): Drive[] =>
  REACH.map(([kind, which, down, up]) => {
    const inner = INNER[place];
    const side = which === '' ? '' : `_${which === 'inner' ? inner : inner === 'l' ? 'r' : 'l'}`;
    const j = PERSON_JOINTS.findIndex((x) => x.name === kind + side);
    if (j < 0) throw new Error(`no joint ${kind}${side}`);
    return { joint: who * JOINTS + j, rest: ROLL_STANCE[j]! * RAD, target: ROLL_TARGETS[j]! * RAD, down: down * RAD, up: up * RAD, sign: TOWARDS[kind]?.[place] ?? 1 };
  });

export class RollSim {
  readonly model: MjModel;
  readonly data: MjData;
  readonly places: readonly Place[];
  private readonly mj: MainModule;
  readonly drives: readonly (readonly Drive[])[];
  /** For every joint of A, then of B, in actuator order: where its angle and its speed are stored. */
  readonly angleAt: number[];
  readonly speedAt: number[];
  /** Where the angle and the speed of the log are stored. */
  readonly logAngle: number;
  readonly logSpeed: number;
  /** Where the seven numbers of everybody's hips begin, and their six speeds. */
  readonly hipsAt: number[];
  readonly hipsSpeedAt: number[];
  /** Body numbers, for A and for B. */
  readonly pelvis: readonly number[];
  readonly chest: readonly number[];
  /** Everybody's inner foot, then the outer one. */
  readonly feet: readonly (readonly [number, number])[];
  /** Newtons: what everybody weighs in this attempt. */
  readonly weight: number[];
  private readonly nominalMass: Float64Array;
  private readonly nominalInertia: Float64Array;
  private readonly targets: Float64Array;
  readonly muscles: Muscles;
  private readonly logGeom: number;
  private log: LogKind = { drag: LOG.drag };
  private sling = 0;
  private steps = 0;
  totalSteps = 0;

  constructor(mj: MainModule, places: readonly Place[] = [0, 1]) {
    this.mj = mj;
    this.places = places;
    this.model = mj.MjModel.from_xml_string(rollModelXml(places));
    this.data = new mj.MjData(this.model);
    const { model } = this;
    const find = (kind: { value: number }, name: string): number => {
      const i = mj.mj_name2id(model, kind.value, name);
      if (i < 0) throw new Error(`model has no "${name}"`);
      return i;
    };
    const { mjOBJ_BODY: BODY, mjOBJ_JOINT: JOINT, mjOBJ_GEOM: GEOM } = mj.mjtObj;
    const [qposAt, dofAt] = [model.jnt_qposadr as Int32Array, model.jnt_dofadr as Int32Array];
    const joints = Array.from({ length: model.nu }, (_, i) => (model.actuator_trnid as Int32Array)[2 * i] as number);
    this.angleAt = joints.map((j) => qposAt[j] as number);
    this.speedAt = joints.map((j) => dofAt[j] as number);
    const turn = find(JOINT, 'turn');
    this.logAngle = qposAt[turn] as number;
    this.logSpeed = dofAt[turn] as number;
    this.logGeom = find(GEOM, 'log');
    const names = places.map((_, w) => (w === 0 ? 'a_' : 'b_'));
    this.hipsAt = names.map((p) => qposAt[find(JOINT, `${p}free`)] as number);
    this.hipsSpeedAt = names.map((p) => dofAt[find(JOINT, `${p}free`)] as number);
    this.pelvis = names.map((p) => find(BODY, `${p}pelvis`));
    this.chest = names.map((p) => find(BODY, `${p}chest`));
    this.feet = places.map((place, w) => {
      const inner = INNER[place];
      return [find(BODY, `${names[w]}foot_${inner}`), find(BODY, `${names[w]}foot_${inner === 'l' ? 'r' : 'l'}`)];
    });
    this.weight = places.map(() => 0);
    this.drives = places.map((place, w) => drives(w, place));
    this.nominalMass = Float64Array.from(model.body_mass as Float64Array);
    this.nominalInertia = Float64Array.from(model.body_inertia as Float64Array);
    this.targets = Float64Array.from(places.flatMap(() => ROLL_TARGETS.map((deg) => deg * RAD)));
    this.muscles = new Muscles(model, this.data, PERSON_JOINTS, this.speedAt);
  }

  dispose(): void {
    this.data.delete();
    this.model.delete();
  }
  /** How fast the log turns, rad/s. Plus: its top moves forwards, as everybody looks. */
  get speed(): number {
    return (this.data.qvel as Float64Array)[this.logSpeed]!;
  }
  /** Seconds since the start. */
  get time(): number {
    return this.steps * TIMESTEP;
  }

  /** Start a new attempt. The same seed always gives the same start. */
  reset(seed: number, log: LogKind = { drag: LOG.drag }, help = 0): void {
    const { mj, model, data, targets, places } = this;
    const rng = new Rng(seed);
    const mass = model.body_mass as Float64Array;
    const inertia = model.body_inertia as Float64Array;
    const p = ROLL_PERTURB;
    this.weight.fill(0);
    // Nobody is exactly like anybody else. The log is always the same.
    for (let b = this.pelvis[0]!; b < mass.length; b++) {
      const k = rng.range(1 - p.mass, 1 + p.mass);
      mass[b] = (this.nominalMass[b] as number) * k;
      for (let a = 0; a < 3; a++) inertia[3 * b + a] = (this.nominalInertia[3 * b + a] as number) * k;
      this.weight[b < (this.pelvis[1] ?? Infinity) ? 0 : 1]! += (mass[b] as number) * 9.81;
    }
    (model.geom_friction as Float64Array)[3 * this.logGeom] = rng.range(p.frictionMin, p.frictionMax);
    mj.mj_setConst(model, data);
    mj.mj_resetData(model, data);
    const qpos = data.qpos as Float64Array;
    places.forEach((place, w) => {
      const at = this.hipsAt[w]!;
      qpos[at] = 0;
      qpos[at + 1] = (place === 0 ? 1 : -1) * LOG.place + rng.range(-p.place, p.place);
      qpos[at + 2] = 2;
      const [sin, cos] = onCircle((rng.range(-1, 1) * (p.turnDeg / 360)) / 2);
      qpos[at + 3] = cos;
      qpos[at + 4] = qpos[at + 5] = 0;
      qpos[at + 6] = sin;
      ROLL_STANCE.forEach((deg, i) => {
        qpos[this.angleAt[w * JOINTS + i]!] = deg * RAD;
        targets[w * JOINTS + i] = ROLL_TARGETS[i]! * RAD + rng.range(-1, 1) * p.jointDeg * RAD;
      });
    });
    // The middle of the soles goes to the highest line of the log.
    mj.mj_kinematics(model, data);
    const [xpos, xmat] = [data.xpos as Float64Array, data.xmat as Float64Array];
    this.feet.forEach((feet, w) => {
      const at = this.hipsAt[w]!;
      const x = feet.reduce((sum, b) => sum + xpos[3 * b]! + FOOT_MIDDLE * xmat[9 * b]!, 0) / 2;
      qpos[at]! += rng.range(-p.ahead, p.ahead) - x;
      qpos[at + 2]! -= Math.min(...feet.map((b) => xpos[3 * b + 2]!)) - LEN.ankleHeight - LOG_TOP;
    });
    this.sling = help;
    this.log = 'locked';
    this.steps = 0;
    this.advance(SETTLE);
    this.steps = 0;
    this.log = log;
    data.time = 0;
  }

  private advance(steps: number): void {
    const { mj, model, data, log } = this;
    (data.ctrl as Float64Array).set(this.targets);
    const damping = model.dof_damping as Float64Array;
    const applied = data.qfrc_applied as Float64Array;
    const drag = log === 'locked' ? LOCK : 'motor' in log ? MOTOR : log.drag;
    damping[this.logSpeed] = drag;
    for (let i = 0; i < steps; i++) {
      applied[this.logSpeed] = typeof log === 'object' && 'motor' in log ? drag * log.motor(this.time) : 0;
      for (let k = 0; k < FINER; k++) {
        if (this.sling > 0) this.lift();
        this.muscles.update();
        mj.mj_step(model, data);
      }
      this.steps++;
    }
    if (this.sling > 0) (data.xfrc_applied as Float64Array).fill(0);
    this.totalSteps += steps;
  }
  /** The sling is fixed between the shoulders and always pulls straight up. */
  private lift(): void {
    const { xmat, xpos, xipos, xfrc_applied: force } = this.data as unknown as Record<string, Float64Array>;
    this.chest.forEach((c, who) => {
      const f = this.sling * (this.weight[who] as number);
      force![6 * c + 2] = f;
      force![6 * c + 3] = (xpos![3 * c + 1]! + SLING_AT * xmat![9 * c + 5]! - xipos![3 * c + 1]!) * f;
      force![6 * c + 4] = -(xpos![3 * c]! + SLING_AT * xmat![9 * c + 2]! - xipos![3 * c]!) * f;
    });
  }
  /** One 250 Hz physics step with the current joint targets. */
  stepOnce(): void {
    this.advance(1);
  }

  /** The 19 movements of one person (0 = A, 1 = B), each between -1 and 1. All other joints hold their position. */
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
/** Numbers of one person in the list of positions and of speeds. */
export const ROLL_PERSON = { qpos: PERSON_QPOS, qvel: PERSON_QVEL } as const;
