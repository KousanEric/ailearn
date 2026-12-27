// Toss and catch, one attempt: all three people look 50 times a second and decide for themselves, the physics and the
// judge run 250 times a second. The score is shared: they succeed or fail together. All three have the same brain, but
// it is told whether it is a base or the back, so it can do something else in each place.
import type { MainModule } from '@mujoco/mujoco';
import { type Actor, type AttemptOptions, type AttemptResult, type EventSim, type RewardParts, noteSeen } from './attempt.ts';
import { LEN, STEPS_PER_ACTION, TIMESTEP } from './chairModel.ts';
import { onCircle } from './det.ts';
import { type LevelId, levelAt } from './judge.ts';
import { PERSON_JOINTS } from './pairBody.ts';
import type { BrainShape } from './policy.ts';
import { TOSS_LEVELS, TOSS_RULES, TossJudge, type TossMeasurement, quiet } from './tossJudge.ts';
import { PLACES, TOSS_JOINTS as JOINTS, TOSS_PEOPLE, TOSS_SENSOR as SENSOR, tossSensor } from './tossModel.ts';
import { MIRRORED, SIDES, TOSS_MOVES, TossSim } from './tossSim.ts';

const CONTROL_DT = STEPS_PER_ACTION * TIMESTEP;
const ONE_WEIGHT = 60 * 9.81;
const TORQUE_LIMIT = PERSON_JOINTS.map((j) => Math.max(j.neg, j.pos));
const WHO = [0, 1, 2] as const;
const FOOT_MIDDLE = LEN.foot * 0.24;
/** From the elbow to the middle of the hand. */
const HAND = LEN.forearm + LEN.hand / 2;
/** Until level 3 nothing has to be tossed: how high it still has to go (sense 123) counts as varying by 1 m from the beginning. */
export const TOSS_BRAIN: BrainShape = { obs: 125, hidden: 64, act: TOSS_MOVES, moves: TOSS_MOVES, first: 0.1, vary: 0.3, least: { 123: 1 } };

/** The way everybody looks: A towards minus y, B towards plus y, C towards plus x. */
const AHEAD = PLACES.map(({ looks }) => (looks === 0 ? [1, 0] : [0, Math.sign(looks)]) as [number, number]);
/** Everybody's first side: towards the feet of the dummy for A and B, plus y for C. */
const ASIDE = AHEAD.map(([x, y], w) => [-y * MIRRORED[w]!, x * MIRRORED[w]!] as [number, number]);
/** Whose hands everybody sees, in this order. */
const MATES: readonly (readonly [who: number, side: 0 | 1])[][] = [
  [[1, 0], [1, 1], [2, 0], [2, 1]], // C's left hand is on the side of A,
  [[0, 0], [0, 1], [2, 1], [2, 0]], // and the right one on the side of B
  [[0, 0], [0, 1], [1, 0], [1, 1]],
];
const bell = (x: number): number => 1 / (1 + x * x);

/** Reads the world: for the judge, and for everybody's own eyes. */
class Senses {
  readonly now: TossMeasurement = quiet();
  /** Speed of the dummy's centre of mass, m/s. */
  readonly speed: [number, number, number] = [0, 0, 0];
  private readonly sim: TossSim;
  private readonly at = TOSS_PEOPLE.map((p, w) => ({
    feet: SIDES[w]!.map((s) => tossSensor(`${p}foot_${s}`)),
    arms: SIDES[w]!.map((s) => tossSensor(`${p}arm_${s}`)),
    floor: tossSensor(`${p}floor`),
    all: tossSensor(`${p}all`),
    deep: tossSensor(`${p}deep`),
  }));
  private readonly dummyFloor = tossSensor('d_floor');
  private readonly between = ['ab', 'ac', 'bc'].map(tossSensor);
  private readonly obs = WHO.map(() => new Float64Array(TOSS_BRAIN.obs));
  private readonly was: [number, number, number] = [0, 0, 0];
  qpos!: Float64Array;
  qvel!: Float64Array;
  xpos!: Float64Array;
  xmat!: Float64Array;
  com!: Float64Array;
  sensors!: Float64Array;
  force!: Float64Array;

  constructor(sim: TossSim) {
    this.sim = sim;
    this.read();
  }
  private read(): void {
    const d = this.sim.data;
    this.qpos = d.qpos as Float64Array;
    this.qvel = d.qvel as Float64Array;
    this.xpos = d.xpos as Float64Array;
    this.xmat = d.xmat as Float64Array;
    this.com = d.subtree_com as Float64Array;
    this.sensors = d.sensordata as Float64Array;
    this.force = d.actuator_force as Float64Array;
  }
  begin(): void {
    if (this.qpos.length === 0) this.read();
    const c = 3 * this.sim.pelvis[3]!;
    for (const a of WHO) this.was[a] = this.com[c + a]!;
    this.measure();
    this.speed.fill(0); // it is let go without any speed
  }
  /** Call after every physics step. */
  measure(): void {
    if (this.qpos.length === 0) this.read(); // WASM memory has grown, and the old windows into it are gone
    const { sim, sensors: s, xmat, com, qvel, now: m, was, speed } = this;
    const d = sim.pelvis[3]!;
    for (const a of WHO) {
      const x = com[3 * d + a]!;
      speed[a] = (x - was[a]!) / TIMESTEP;
      was[a] = m.at[a] = x;
    }
    m.speed = Math.sqrt(speed[0] ** 2 + speed[1] ** 2 + speed[2] ** 2);
    const c = 9 * sim.chest[3]!;
    m.lean = xmat[c + 8]!; // how much the line from the hips to the head points upwards
    m.faceUp = xmat[c + 6]! > 0;
    m.touched = m.armsUp = m.peopleUp = m.peopleOnFloor = 0;
    let [fx, fy, depth] = [0, 0, 0];
    this.at.forEach((at, w) => {
      m.arms[w as 0 | 1 | 2] = 0;
      for (const i of at.arms) {
        const [x, y, z] = [s[i + 1]!, s[i + 2]!, s[i + 3]!];
        m.arms[w as 0 | 1 | 2] += Math.sqrt(x * x + y * y + z * z);
        m.armsUp += z;
      }
      m.touched += s[at.all]!;
      fx += s[at.all + 1]!;
      fy += s[at.all + 2]!;
      m.peopleUp += s[at.all + 3]!;
      m.peopleOnFloor += s[at.floor]! - s[at.feet[0]!]! - s[at.feet[1]!]!;
      if (s[at.deep]! > 0) depth = Math.max(depth, -s[at.deep + SENSOR.dist]!);
    });
    for (const i of this.between) if (s[i]! > 0) depth = Math.max(depth, -s[i + SENSOR.dist]!);
    m.load = Math.sqrt(fx * fx + fy * fy + m.peopleUp ** 2) / sim.weight[3]!;
    m.onFloor = s[this.dummyFloor]!;
    m.depth = depth;
    const head = sim.headAt(3);
    // Two heads of 10 cm radius each touch from here on.
    m.heads = WHO.some((w) => sim.headAt(w).reduce((sum, x, a) => sum + (x - head[a]!) ** 2, 0) < 0.2 ** 2);
    let top = 0;
    for (let i = 0; i < qvel.length; i++) {
      const a = Math.abs(qvel[i]!);
      if (!(a <= top)) top = a; // NaN gets through on purpose
    }
    m.topSpeed = top;
  }

  /** Middle of a hand. */
  private hand(w: number, side: 0 | 1): [number, number, number] {
    const b = this.sim.forearms[w]![side];
    const { xpos, xmat } = this;
    return [xpos[3 * b]! - HAND * xmat[9 * b + 2]!, xpos[3 * b + 1]! - HAND * xmat[9 * b + 5]!, xpos[3 * b + 2]! - HAND * xmat[9 * b + 8]!];
  }

  /** What one person knows. Everything is described as this person sees it: ahead, towards the first side, up. */
  look(w: number, last: Float64Array, time: number, toToss: number, help: number): Float64Array {
    const { sim, xpos, xmat, qpos, qvel, com, sensors: s } = this;
    const o = this.obs[w]!;
    const [ax, ay] = AHEAD[w]!;
    const [sx, sy] = ASIDE[w]!;
    const m = MIRRORED[w]!;
    const p = sim.pelvis[w]!;
    const v = sim.hipsSpeedAt[w]!;
    let i = 0;
    /** A direction in the world. */
    const seen = (x: number, y: number, z: number): void => {
      o[i++] = ax * x + ay * y;
      o[i++] = sx * x + sy * y;
      o[i++] = z;
    };
    /** A turning speed in the world. In a mirror, turning works the other way round than moving. */
    const turning = (x: number, y: number, z: number): void => {
      o[i++] = m * (ax * x + ay * y);
      o[i++] = m * (sx * x + sy * y);
      o[i++] = m * z;
    };
    o[i++] = xmat[9 * p + 6]!; // which way is up, seen from the hips
    o[i++] = m * xmat[9 * p + 7]!;
    o[i++] = xmat[9 * p + 8]!;
    o[i++] = m * qvel[v + 3]!; // how fast the hips tip and turn
    o[i++] = qvel[v + 4]!;
    o[i++] = m * qvel[v + 5]!;
    seen(qvel[v]!, qvel[v + 1]!, qvel[v + 2]!);
    const c = sim.chest[w]!;
    o[i++] = ax * xmat[9 * c + 2]! + ay * xmat[9 * c + 5]!; // the chest leans
    o[i++] = sx * xmat[9 * c + 2]! + sy * xmat[9 * c + 5]!;
    o[i++] = xpos[3 * p + 2]!;
    o[i++] = sx * xmat[9 * p]! + sy * xmat[9 * p + 3]!; // the hips have turned to the side
    const feet = sim.feet[w]!;
    const middle = [0, 1].map((a) => feet.reduce((sum, b) => sum + (xpos[3 * b + a]! + FOOT_MIDDLE * xmat[9 * b + 3 * a]!) / 2, 0)) as [number, number];
    const [cx, cy] = [com[3 * p]! - middle[0], com[3 * p + 1]! - middle[1]];
    o[i++] = ax * cx + ay * cy;
    o[i++] = sx * cx + sy * cy;
    feet.forEach((b, k) => {
      seen(xpos[3 * b]! - xpos[3 * p]!, xpos[3 * b + 1]! - xpos[3 * p + 1]!, xpos[3 * b + 2]! - LEN.ankleHeight);
      o[i++] = -s[this.at[w]!.feet[k]! + 3]! / ONE_WEIGHT; // the sensor gives the force on the floor
    });
    for (const d of sim.drives[w]!) o[i++] = d.sign * (qpos[sim.angleAt[d.joint]!]! - d.rest);
    for (const d of sim.drives[w]!) o[i++] = d.sign * qvel[sim.speedAt[d.joint]!]!;
    for (const x of last) o[i++] = x;
    // What the arms feel.
    for (const a of this.at[w]!.arms) seen(s[a + 1]! / ONE_WEIGHT, s[a + 2]! / ONE_WEIGHT, s[a + 3]! / ONE_WEIGHT);
    // The dummy, seen from the own chest.
    const [dp, dc] = [sim.pelvis[3]!, sim.chest[3]!];
    for (const b of [dp, dc]) seen(xpos[3 * b]! - xpos[3 * c]!, xpos[3 * b + 1]! - xpos[3 * c + 1]!, xpos[3 * b + 2]! - xpos[3 * c + 2]!);
    seen(...this.speed);
    seen(xmat[9 * dc + 2]!, xmat[9 * dc + 5]!, xmat[9 * dc + 8]!); // where its head points
    seen(xmat[9 * dc]!, xmat[9 * dc + 3]!, xmat[9 * dc + 6]!); // and its face
    const t = sim.hipsSpeedAt[3]!;
    const [u, y, z] = [qvel[t + 3]!, qvel[t + 4]!, qvel[t + 5]!]; // stored as the dummy itself would feel it
    turning(xmat[9 * dp]! * u + xmat[9 * dp + 1]! * y + xmat[9 * dp + 2]! * z, xmat[9 * dp + 3]! * u + xmat[9 * dp + 4]! * y + xmat[9 * dp + 5]! * z, xmat[9 * dp + 6]! * u + xmat[9 * dp + 7]! * y + xmat[9 * dp + 8]! * z);
    for (const [mate, side] of MATES[w]!) {
      const [hx, hy, hz] = this.hand(mate, side);
      seen(hx - xpos[3 * c]!, hy - xpos[3 * c + 1]!, hz - xpos[3 * c + 2]!);
    }
    o[i++] = w === 2 ? 1 : 0;
    // Everybody hears the same count, one beat a second.
    const [sin, cos] = onCircle(time);
    o[i++] = time / TOSS_RULES.timeLimit;
    o[i++] = sin;
    o[i++] = cos;
    o[i++] = toToss; // how high it still has to be tossed, metres
    o[i++] = help;
    if (i !== o.length) throw new Error(`${i} numbers instead of ${o.length}`);
    return o;
  }
}

type TossWeights = Record<'alive' | 'stand' | 'carry' | 'hold' | 'swing' | 'flight' | 'soft' | 'jerk' | 'effort', number> & { land?: number };

export class TossAttempts implements EventSim {
  readonly people = 3;
  readonly brain = TOSS_BRAIN;
  readonly sim: TossSim;
  readonly senses: Senses;
  private readonly last = WHO.map(() => new Float64Array(TOSS_MOVES));

  constructor(mj: MainModule) {
    this.sim = new TossSim(mj);
    this.senses = new Senses(this.sim);
  }

  run(actors: readonly Actor[], seed: number, opt: AttemptOptions): AttemptResult {
    if (actors.length !== this.people) throw new Error('toss and catch needs three people');
    const { sim, senses, last } = this;
    const level = levelAt(TOSS_LEVELS, opt.level);
    const help = opt.help ?? 0;
    const w = opt.weights as TossWeights;
    const before = sim.totalSteps;
    // In practice, the drop and the weight may still be somewhere between the level below and this one.
    const easier = opt.easier ?? 0;
    const below = easier > 0 ? levelAt(TOSS_LEVELS, (opt.level - 1) as LevelId) : level;
    const between = (what: 'kilograms' | 'drop'): number => level[what] + easier * (below[what] - level[what]);
    sim.reset(seed, between('kilograms'), between('drop'), help);
    senses.begin();
    const { now } = senses;
    const judge = new TossJudge(level);
    const parts = { alive: 0, stand: 0, carry: 0, hold: 0, swing: 0, flight: 0, land: 0, soft: 0, jerk: 0, effort: 0 } satisfies RewardParts;
    const total = (): number => Object.values(parts).reduce((a, b) => a + b, 0);
    const frames: Float32Array[] = opt.record ? [sim.qposCopy()] : [];
    for (const l of last) l.fill(0);
    let [steps, maxDepth, scored, work, hardest, best, flown] = [0, 0, 0, 0, 0, 0, 0];
    /** The dummy lies on the arms for the first time at this height. Tossing is measured from here. */
    let lay = Infinity;
    let going = true;
    const toToss = (): number => (judge.tossed ? 0 : level.toss);
    for (let i = 0; i < Math.round(TOSS_RULES.timeLimit / CONTROL_DT) && going; i++) {
      // Everybody looks before anybody moves.
      const seen = last.map((l, who) => senses.look(who, l, i * CONTROL_DT, toToss(), help));
      let jerk = 0;
      actors.forEach((actor, who) => {
        if (opt.obsStats) noteSeen(opt.obsStats, seen[who]!);
        const a = actor.act(seen[who]!);
        for (let k = 0; k < TOSS_MOVES; k++) {
          jerk += (a[k]! - last[who]![k]!) ** 2;
          last[who]![k] = a[k]!;
        }
        sim.move(who, a);
      });
      for (let k = 0; k < STEPS_PER_ACTION && going; k++) {
        sim.stepOnce();
        senses.measure();
        going = judge.step(now);
        steps++;
        maxDepth = Math.max(maxDepth, now.depth);
        for (let j = 0; j < 3 * JOINTS; j++) {
          const power = senses.force[j]! * senses.qvel[sim.speedAt[j]!]!;
          if (power > 0) work += power * TIMESTEP;
        }
        if (now.touched > 0) lay = Math.min(lay, now.at[2]);
        if (!judge.tossed && now.touched > 0 && senses.speed[2] > 0) {
          // So high would it fly if everybody let go now. Only what is more than ever before in this attempt counts.
          const would = Math.min(1.5, now.at[2] - lay + senses.speed[2] ** 2 / (2 * 9.81));
          if (would > best) {
            parts.swing += w.swing * (would - best);
            best = would;
          }
        }
        if (opt.record && Math.floor(steps * TIMESTEP * 30) > Math.floor((steps - 1) * TIMESTEP * 30)) frames.push(sim.qposCopy());
      }
      // Higher than asked for is not better: what flies high also falls hard.
      const high = Math.min(level.toss, judge.height);
      parts.flight += w.flight * (high - flown);
      flown = high;
      // Before looking at the faults: a toss that comes down too far away is one, and should still be worth more than one
      // that comes down even further away.
      parts.land = (w.land ?? 0) * judge.landing;
      if (judge.failed) {
        for (const x of opt.witnesses ?? []) x.reward(total() - scored);
        break;
      }
      parts.alive += w.alive * CONTROL_DT;
      for (const who of WHO) parts.stand += (w.stand / 3) * bell((1 - senses.xmat[9 * sim.chest[who]! + 8]!) / 0.15) * CONTROL_DT;
      if (now.touched > 0) {
        const armed = Math.min(1, now.arms.filter((f) => f >= TOSS_RULES.armForce).length / TOSS_RULES.holders);
        parts.carry += w.carry * armed * bell(now.speed / 0.5) * Math.min(1, now.at[2] / 1) * CONTROL_DT;
      }
      if (judge.hold > 0) parts.hold += w.hold * CONTROL_DT;
      parts.soft -= w.soft * Math.max(0, judge.hardest - hardest);
      hardest = judge.hardest;
      let effort = 0;
      for (let j = 0; j < 3 * JOINTS; j++) effort += (senses.force[j]! / TORQUE_LIMIT[j % JOINTS]!) ** 2;
      parts.jerk -= (w.jerk * jerk * CONTROL_DT) / (3 * TOSS_MOVES);
      parts.effort -= (w.effort * effort * CONTROL_DT) / (3 * JOINTS);
      const so = total();
      for (const x of opt.witnesses ?? []) x.reward(so - scored);
      scored = so;
      if (judge.success && opt.stopOnSuccess) break;
    }
    const end = Math.min(steps * TIMESTEP, TOSS_RULES.timeLimit);
    opt.witnesses?.forEach((x, who) => x.end(senses.look(who, last[who]!, end, toToss(), help), judge.failed !== null || (level.hold === 0 && judge.tossed)));
    return {
      seed,
      score: total(),
      parts,
      seconds: judge.reached,
      success: judge.success,
      failed: judge.failed,
      duration: steps * TIMESTEP,
      physicsSteps: sim.totalSteps - before,
      maxOverlap: maxDepth,
      pushes: [],
      /** height and airtime: of the highest toss. load: the hardest push on the dummy, in multiples of its weight. */
      facts: { help, height: judge.height, airtime: judge.airtime, load: judge.hardest, hold: judge.bestHold, work },
      frames,
    };
  }
}
