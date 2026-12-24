// One attempt: the brain looks 50 times a second, the physics and the judge run 250 times a second.
import { JOINTS, SENSOR_NAMES, SENSOR_STRIDE, STEPS_PER_ACTION, TIMESTEP } from './chairModel.ts';
import type { ChairSim } from './chairSim.ts';
import { type FailReason, Judge, type Level, type Measurement, RULES } from './judge.ts';
import { ACT_SIZE, OBS_SIZE, actionToTargets } from './policy.ts';
import { Pushes } from './pushes.ts';

/** Weight of every part of the score, per second of simulated time. */
export interface RewardWeights {
  alive: number;
  lift: number;
  balance: number;
  feetOff: number;
  jerk: number;
  effort: number;
}
export const REWARD_PARTS = ['alive', 'lift', 'balance', 'feetOff', 'jerk', 'effort'] as const;
export type RewardParts = Record<(typeof REWARD_PARTS)[number], number>;

export interface AttemptResult {
  seed: number;
  score: number;
  parts: RewardParts;
  seconds: number; // longest valid hold
  success: boolean;
  failed: FailReason | null;
  duration: number; // simulated seconds until the end
  physicsSteps: number;
  maxTiltSin: number;
  /** Deepest overlap between the person and anything else, metres. */
  maxOverlap: number;
  /** Seconds with front legs up, and with both feet off the floor. */
  legsUpTime: number;
  feetOffTime: number;
  /** Average share of the total weight carried by the feet while the front legs were up. */
  feetLoad: number;
  /** When somebody pushed (seconds into the attempt) and how hard (newtons, plus is forwards). */
  pushes: Pushes['given'];
  /** 30 fps states, only when recording. */
  frames: Float32Array[];
}

/** Anything that looks at the situation and answers with 11 numbers between -1 and 1. */
export interface Actor {
  act(obs: Float64Array): Float64Array;
}

/** Hears about every moment of an attempt. Used by the algorithms that learn from single movements. */
export interface Witness {
  /** Score earned by the latest movement. */
  reward(value: number): void;
  /** The situation at the end. `failed` is false if only the time was up. */
  end(obs: Float64Array, failed: boolean): void;
}

export interface AttemptOptions {
  level: Level;
  weights: RewardWeights;
  /** Allow different movements left and right. */
  free?: boolean;
  record?: boolean;
  /** Adds up observations for normalisation: [sum..., sum of squares..., count]. */
  obsStats?: Float64Array;
  witness?: Witness;
  /** End as soon as the goal is reached (tests), or play to the time limit (training). */
  stopOnSuccess?: boolean;
}

const at = (name: string): number => {
  const i = SENSOR_NAMES.indexOf(name);
  if (i < 0) throw new Error(`no sensor ${name}`);
  return i * SENSOR_STRIDE;
};
const S = {
  footL: at('foot_l_floor'),
  footR: at('foot_r_floor'),
  person: at('person_floor'),
  seat: at('pelvis_seat'),
  armL: at('forearm_l_chair'),
  armR: at('forearm_r_chair'),
  shinL: at('shin_l_legs'),
  shinR: at('shin_r_legs'),
  hookL: at('foot_l_chair'),
  hookR: at('foot_r_chair'),
};
const OVERLAP_AT = SENSOR_NAMES.length * SENSOR_STRIDE;
const TORQUE_LIMIT: number[] = [JOINTS.waist.torqueNeg];
for (const n of ['hip', 'knee', 'ankle', 'shoulder', 'elbow'] as const) {
  const top = Math.max(JOINTS[n].torqueNeg, JOINTS[n].torquePos);
  TORQUE_LIMIT.push(top, top);
}
const CONTROL_DT = STEPS_PER_ACTION * TIMESTEP;
const TOTAL_WEIGHT = 65 * 9.81;

/** Live windows into WASM memory. They go stale if that memory grows, so they are re-read when needed. */
class Views {
  qpos!: Float64Array;
  qvel!: Float64Array;
  xpos!: Float64Array;
  xmat!: Float64Array;
  site!: Float64Array;
  com!: Float64Array;
  sensors!: Float64Array;
  force!: Float64Array;
  geomPos!: Float64Array;
  geomMat!: Float64Array;
  private readonly sim: ChairSim;
  constructor(sim: ChairSim) {
    this.sim = sim;
    this.read();
  }
  read(): void {
    const d = this.sim.data;
    this.qpos = d.qpos as Float64Array;
    this.qvel = d.qvel as Float64Array;
    this.xpos = d.xpos as Float64Array;
    this.xmat = d.xmat as Float64Array;
    this.site = d.site_xpos as Float64Array;
    this.com = d.subtree_com as Float64Array;
    this.sensors = d.sensordata as Float64Array;
    this.force = d.actuator_force as Float64Array;
    this.geomPos = d.geom_xpos as Float64Array;
    this.geomMat = d.geom_xmat as Float64Array;
  }
  refresh(): void {
    if (this.qpos.length === 0) this.read();
  }
}

export class ChairAttempts {
  private readonly sim: ChairSim;
  private readonly v: Views;
  private readonly footGeoms: number[];
  private readonly footSize: number[][];
  private readonly obs = new Float64Array(OBS_SIZE);
  private readonly targets = new Float64Array(ACT_SIZE);
  private readonly lastAction = new Float64Array(ACT_SIZE);
  private lastCom: [number, number] = [0, 0];

  constructor(sim: ChairSim, geomId: (name: string) => number) {
    this.sim = sim;
    this.v = new Views(sim);
    this.footGeoms = [geomId('foot_l'), geomId('foot_r')];
    const size = sim.model.geom_size as Float64Array;
    this.footSize = this.footGeoms.map((g) => Array.from(size.subarray(3 * g, 3 * g + 3)));
  }

  /** Height of the lowest corner of a foot box. */
  private footHeight(side: 0 | 1): number {
    const g = this.footGeoms[side] ?? 0;
    const s = this.footSize[side] ?? [];
    const m = this.v.geomMat;
    let z = this.v.geomPos[3 * g + 2] ?? 0;
    for (let k = 0; k < 3; k++) z -= Math.abs(m[9 * g + 6 + k] ?? 0) * (s[k] ?? 0);
    return z;
  }

  private measure(out: Measurement): void {
    const { sensors: s, xmat, site, qvel } = this.v;
    const { bodyChair, siteFrontL, siteFrontR } = this.sim;
    out.tiltSin = xmat[9 * bodyChair + 6] as number;
    out.frontLegHeight = Math.min(site[3 * siteFrontL + 2] as number, site[3 * siteFrontR + 2] as number);
    out.lowestFoot = Math.min(this.footHeight(0), this.footHeight(1));
    out.pelvisOnSeat = (s[S.seat] as number) > 0;
    out.otherFloorContacts = (s[S.person] as number) - (s[S.footL] as number) - (s[S.footR] as number);
    out.forearmChairContacts = (s[S.armL] as number) + (s[S.armR] as number);
    out.legChairContacts = (s[S.shinL] as number) + (s[S.shinR] as number) + (s[S.hookL] as number) + (s[S.hookR] as number);
    out.overlap = -Math.min(0, s[OVERLAP_AT] as number, s[OVERLAP_AT + 1] as number);
    let top = 0;
    for (let i = 0; i < qvel.length; i++) {
      const a = Math.abs(qvel[i] as number);
      if (!(a <= top)) top = a; // NaN gets through on purpose
    }
    out.topSpeed = top;
  }

  private observe(): Float64Array {
    const { qpos, qvel, xmat, xpos, com, sensors: s } = this.v;
    const c = this.sim.bodyChair;
    const p = this.sim.bodyPelvis;
    const o = this.obs;
    const X = (m: number, k: number): number => xmat[9 * m + k] as number;
    // Centre of mass of person + chair, relative to the back legs' feet.
    const cx = (com[0] as number) - (xpos[3 * c] as number);
    const cz = com[2] as number;
    // Pelvis in the chair's own frame.
    const dx = (xpos[3 * p] as number) - (xpos[3 * c] as number);
    const dy = (xpos[3 * p + 1] as number) - (xpos[3 * c + 1] as number);
    const dz = (xpos[3 * p + 2] as number) - (xpos[3 * c + 2] as number);
    let i = 0;
    o[i++] = X(c, 6); // chair tilt
    o[i++] = -(qvel[4] as number); // chair tilt speed
    o[i++] = X(c, 7); // chair sideways lean
    o[i++] = cx;
    o[i++] = cz;
    o[i++] = (cx - this.lastCom[0]) / CONTROL_DT;
    o[i++] = (cz - this.lastCom[1]) / CONTROL_DT;
    o[i++] = Math.min(this.v.site[3 * this.sim.siteFrontL + 2] as number, this.v.site[3 * this.sim.siteFrontR + 2] as number);
    o[i++] = this.footHeight(0);
    o[i++] = this.footHeight(1);
    o[i++] = (s[S.footL] as number) > 0 ? 1 : 0;
    o[i++] = (s[S.footR] as number) > 0 ? 1 : 0;
    o[i++] = X(c, 0) * dx + X(c, 3) * dy + X(c, 6) * dz;
    o[i++] = X(c, 2) * dx + X(c, 5) * dy + X(c, 8) * dz;
    o[i++] = X(p, 6); // pelvis lean
    o[i++] = -(qvel[10] as number);
    for (let k = 0; k < 11; k++) o[i++] = qpos[14 + k] as number;
    for (let k = 0; k < 11; k++) o[i++] = qvel[12 + k] as number;
    this.lastCom = [cx, cz];
    return o;
  }

  run(policy: Actor, seed: number, opt: AttemptOptions): AttemptResult {
    const { sim, v, targets, lastAction } = this;
    const { level, weights: w } = opt;
    const before = sim.totalSteps;
    sim.reset(seed);
    v.refresh();
    const judge = new Judge(level);
    const m: Measurement = {
      tiltSin: 0,
      frontLegHeight: 0,
      lowestFoot: 0,
      pelvisOnSeat: true,
      otherFloorContacts: 0,
      forearmChairContacts: 0,
      legChairContacts: 0,
      overlap: 0,
      topSpeed: 0,
    };
    const parts: RewardParts = { alive: 0, lift: 0, balance: 0, feetOff: 0, jerk: 0, effort: 0 };
    const frames: Float32Array[] = [];
    lastAction.fill(0);
    const c = sim.bodyChair;
    this.lastCom = [(v.com[0] as number) - (v.xpos[3 * c] as number), v.com[2] as number];
    const limit = Math.round(level.timeLimit / CONTROL_DT);
    let maxTiltSin = 0;
    let maxOverlap = 0;
    let legsUp = 0;
    let feetOff = 0;
    let feetForce = 0;
    let steps = 0;
    const pushes = level.pushes ? new Pushes(seed) : null;
    let alive = true;
    const total = (): number => parts.alive + parts.lift + parts.balance + parts.feetOff + parts.jerk + parts.effort;
    let scored = 0;
    if (opt.record) frames.push(sim.qposCopy());
    for (let i = 0; i < limit && alive; i++) {
      const obs = this.observe();
      const stats = opt.obsStats;
      if (stats) {
        for (let k = 0; k < OBS_SIZE; k++) {
          const x = obs[k] as number;
          stats[k] = (stats[k] as number) + x;
          stats[OBS_SIZE + k] = (stats[OBS_SIZE + k] as number) + x * x;
        }
        stats[2 * OBS_SIZE] = (stats[2 * OBS_SIZE] as number) + 1;
      }
      const a = policy.act(obs);
      actionToTargets(a, opt.free ?? false, targets);
      sim.setTargets(targets);
      for (let k = 0; k < STEPS_PER_ACTION && alive; k++) {
        if (pushes) sim.push(pushes.next(judge.holding, steps * TIMESTEP));
        sim.stepOnce();
        v.refresh();
        this.measure(m);
        alive = judge.step(m);
        steps++;
        if (m.tiltSin > maxTiltSin) maxTiltSin = m.tiltSin;
        if (m.overlap > maxOverlap) maxOverlap = m.overlap;
        if (m.lowestFoot >= RULES.footClearance) feetOff++;
        if (m.frontLegHeight >= RULES.frontLegClearance) {
          legsUp++;
          feetForce += norm3(v.sensors, S.footL + 1) + norm3(v.sensors, S.footR + 1);
        }
        // 30 fps out of 250 Hz: a frame whenever a multiple of 1/30 s is passed.
        if (opt.record && Math.floor(steps * TIMESTEP * 30) > Math.floor((steps - 1) * TIMESTEP * 30)) frames.push(sim.qposCopy());
      }
      if (!alive) {
        opt.witness?.reward(0);
        break;
      }
      // Score. "lift" grows until the chair is a little past the goal, so that it does not settle right on the line.
      // "balance" is best with the weight over the back legs.
      const lifted = Math.max(0, Math.min(1, level.minTiltSin > 0 ? m.tiltSin / (level.minTiltSin * 1.1) : m.frontLegHeight / (RULES.frontLegClearance * 1.3)));
      const off = ((v.com[0] as number) - (v.xpos[3 * c] as number)) / 0.08;
      parts.alive += w.alive * CONTROL_DT;
      parts.lift += w.lift * lifted * CONTROL_DT;
      parts.balance += (w.balance * CONTROL_DT) / (1 + off * off);
      if (level.feetMustBeOff && m.frontLegHeight >= RULES.frontLegClearance) {
        parts.feetOff += w.feetOff * CONTROL_DT * Math.max(0, Math.min(1, m.lowestFoot / (RULES.footClearance * 1.5)));
      }
      let jerk = 0;
      const used = opt.free ? ACT_SIZE : 6;
      for (let k = 0; k < used; k++) {
        const d = (a[k] as number) - (lastAction[k] as number);
        jerk += d * d;
        lastAction[k] = a[k] as number;
      }
      let effort = 0;
      for (let k = 0; k < 11; k++) {
        const t = (v.force[k] as number) / (TORQUE_LIMIT[k] as number);
        effort += t * t;
      }
      parts.jerk -= (w.jerk * jerk * CONTROL_DT) / used;
      parts.effort -= (w.effort * effort * CONTROL_DT) / 11;
      if (opt.witness) {
        const now = total();
        opt.witness.reward(now - scored);
        scored = now;
      }
      if (judge.success && opt.stopOnSuccess) break;
    }
    opt.witness?.end(alive ? this.observe() : this.obs, !alive);
    let score = 0;
    for (const name of REWARD_PARTS) score += parts[name];
    return {
      seed,
      score,
      parts,
      seconds: judge.seconds,
      success: judge.success,
      failed: judge.failed,
      duration: steps * TIMESTEP,
      physicsSteps: sim.totalSteps - before,
      maxTiltSin,
      maxOverlap,
      legsUpTime: legsUp * TIMESTEP,
      feetOffTime: feetOff * TIMESTEP,
      feetLoad: legsUp > 0 ? feetForce / legsUp / TOTAL_WEIGHT : 0,
      pushes: pushes?.given ?? [],
      frames,
    };
  }
}

function norm3(a: Float64Array, i: number): number {
  const x = a[i] as number;
  const y = a[i + 1] as number;
  const z = a[i + 2] as number;
  return Math.sqrt(x * x + y * y + z * z);
}
