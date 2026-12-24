// Log rolling: one attempt at the basics, alone, and one match of two. Everybody looks 50 times a second,
// the physics and the judge run 250 times a second. The brain sees the same 92 numbers in both.
import type { MainModule } from '@mujoco/mujoco';
import { type Actor, type AttemptOptions, type AttemptResult, type EventSim, type RewardParts, noteSeen } from './attempt.ts';
import { LEN, STEPS_PER_ACTION, TIMESTEP } from './chairModel.ts';
import { Rng, mixSeed } from './det.ts';
import { levelAt } from './judge.ts';
import { PERSON_JOINTS } from './pairBody.ts';
import type { BrainShape } from './policy.ts';
import { type LogState, ROLL_LEVELS, ROLL_PRACTICE as P, RollDuelJudge, RollJudge, type RollLevel, type RollVerdict, type Roller, roller } from './rollJudge.ts';
import { INNER, LOG, LOG_TOP, type Place, SENSOR, rollSensor } from './rollModel.ts';
import { type LogKind, ROLL_MOVES, RollSim } from './rollSim.ts';

const CONTROL_DT = STEPS_PER_ACTION * TIMESTEP;
const ONE_WEIGHT = 60 * 9.81;
const TORQUE_LIMIT = PERSON_JOINTS.map((j) => Math.max(j.neg, j.pos));
const FOOT_MIDDLE = LEN.foot * 0.24;
const HALF_SOLE = 0.045;
/** At level 1 the log is locked: its speed (sense 79) and how quickly it gets faster (80) count as varying by 1 rad/s and 2 rad/s² from the beginning. */
export const ROLL_BRAIN: BrainShape = { obs: 92, hidden: 64, act: ROLL_MOVES, moves: ROLL_MOVES, first: 0.1, vary: 0.3, least: { 79: 1, 80: 2 } };

const bell = (x: number): number => 1 / (1 + x * x);

/** Reads the world: for the judge, and for everybody's own eyes. */
class Senses {
  readonly people: readonly Roller[];
  readonly log: LogState = { speed: 0, depth: 0, topSpeed: 0 };
  private readonly sim: RollSim;
  private readonly at: { feet: [number, number]; deep: number[]; log: number; mat: number }[];
  private readonly bump: number;
  private readonly obs: readonly Float64Array[];
  private speedWas = 0;
  private gain = 0;
  qpos!: Float64Array;
  qvel!: Float64Array;
  xpos!: Float64Array;
  xmat!: Float64Array;
  com!: Float64Array;
  sensors!: Float64Array;
  force!: Float64Array;

  constructor(sim: RollSim) {
    this.sim = sim;
    const n = sim.places.length;
    this.people = sim.places.map(roller);
    this.at = sim.places.map((place, w) => {
      const p = w === 0 ? 'a_' : 'b_';
      const sides = INNER[place] === 'l' ? ['l', 'r'] : ['r', 'l'];
      return { feet: sides.map((s) => rollSensor(`${p}foot_${s}`, n)) as [number, number], deep: sides.map((s) => rollSensor(`${p}deep_${s}`, n)), log: rollSensor(`${p}log`, n), mat: rollSensor(`${p}mat`, n) };
    });
    this.bump = n === 2 ? rollSensor('bump', n) : -1;
    this.obs = sim.places.map(() => new Float64Array(ROLL_BRAIN.obs));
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
    this.measure();
    this.speedWas = this.log.speed;
    this.gain = 0;
  }
  /** Call after every physics step. */
  measure(): void {
    if (this.qpos.length === 0) this.read(); // WASM memory has grown, and the old windows into it are gone
    const { sim, xpos, sensors: s, qvel, log } = this;
    let depth = 0;
    const touch = this.bump >= 0 && s[this.bump]! > 0 ? s[this.bump + SENSOR.pos + 1]! : null;
    this.people.forEach((r, w) => {
      const at = this.at[w]!;
      const side = sim.places[w] === 0 ? 1 : -1;
      r.down[0] = s[at.feet[0]]! > 0;
      r.down[1] = s[at.feet[1]]! > 0;
      r.toMiddle = Math.min(...sim.feet[w]!.map((b) => side * xpos[3 * b + 1]!)) - HALF_SOLE;
      r.bodyOnLog = s[at.log]! - s[at.feet[0]]! - s[at.feet[1]]!;
      r.onMat = s[at.mat]!;
      // They touch on somebody's half of the log: the other one has reached over the middle line.
      r.reachesOver = touch !== null && side * touch < 0;
      for (const i of at.deep) if (s[i]! > 0) depth = Math.max(depth, -s[i + SENSOR.dist]!);
    });
    log.depth = depth;
    log.speed = sim.speed;
    let top = 0;
    for (let i = 0; i < qvel.length; i++) {
      const a = Math.abs(qvel[i]!);
      if (!(a <= top)) top = a; // NaN gets through on purpose
    }
    log.topSpeed = top;
  }
  /** Call once before anybody looks: how quickly the log is getting faster, rad/s². */
  feel(): void {
    this.gain = (this.log.speed - this.speedWas) / CONTROL_DT;
    this.speedWas = this.log.speed;
  }
  /**
   * What one person knows. Sideways is plus towards the middle line, and the legs are "inner" and "outer",
   * so nobody knows at which end of the log they are.
   */
  look(w: number, last: Float64Array, help: number): Float64Array {
    const { sim, xpos, xmat, qpos, qvel, com, sensors: s, log } = this;
    const o = this.obs[w]!;
    const side = sim.places[w] === 0 ? 1 : -1;
    const p = sim.pelvis[w]!;
    const v = sim.hipsSpeedAt[w]!;
    let i = 0;
    o[i++] = xmat[9 * p + 6]!; // which way is up, seen from the hips
    o[i++] = -side * xmat[9 * p + 7]!;
    o[i++] = xmat[9 * p + 8]!;
    o[i++] = side * qvel[v + 3]!; // how fast the hips tip and turn
    o[i++] = qvel[v + 4]!;
    o[i++] = -side * qvel[v + 5]!;
    o[i++] = qvel[v]!;
    o[i++] = -side * qvel[v + 1]!;
    o[i++] = qvel[v + 2]!;
    const c = 9 * sim.chest[w]!;
    o[i++] = xmat[c + 2]!; // the chest leans
    o[i++] = -side * xmat[c + 5]!;
    o[i++] = xpos[3 * p + 2]! - LOG_TOP;
    o[i++] = com[3 * p]!; // centre of mass, ahead of the highest line of the log
    const feet = sim.feet[w]!;
    o[i++] = -side * (com[3 * p + 1]! - (xpos[3 * feet[0] + 1]! + xpos[3 * feet[1] + 1]!) / 2);
    feet.forEach((b, k) => {
      o[i++] = xpos[3 * b]! + FOOT_MIDDLE * xmat[9 * b]!; // the middle of the sole, ahead of the highest line
      o[i++] = xpos[3 * b + 2]! - LEN.ankleHeight - LOG_TOP;
      o[i++] = -side * (xpos[3 * b + 1]! - xpos[3 * p + 1]!);
      o[i++] = -s[this.at[w]!.feet[k]! + SENSOR.force + 2]! / ONE_WEIGHT; // the sensor gives the force on the log
    });
    for (const d of sim.drives[w]!) o[i++] = d.sign * (qpos[sim.angleAt[d.joint]!]! - d.rest);
    for (const d of sim.drives[w]!) o[i++] = d.sign * qvel[sim.speedAt[d.joint]!]!;
    for (const x of last) o[i++] = x;
    o[i++] = log.speed;
    o[i++] = this.gain;
    o[i++] = this.people[w]!.toMiddle;
    const u = 1 - w;
    const other = sim.pelvis[u];
    if (other === undefined) while (i < o.length - 1) o[i++] = 0;
    else {
      const oc = 9 * sim.chest[u]!;
      o[i++] = xmat[oc + 2]!; // the opponent leans
      o[i++] = -side * xmat[oc + 5]!;
      o[i++] = xpos[3 * other + 2]! - LOG_TOP;
      for (const b of sim.feet[u]!) {
        o[i++] = xpos[3 * b]! + FOOT_MIDDLE * xmat[9 * b]!;
        o[i++] = xpos[3 * b + 2]! - LEN.ankleHeight - LOG_TOP;
      }
      o[i++] = this.people[u]!.toMiddle;
      o[i++] = 1; // somebody is there
    }
    o[i++] = help;
    if (i !== o.length) throw new Error(`${i} numbers instead of ${o.length}`);
    return o;
  }
}

/**
 * The motor of level 4: straight ramps from one speed to the next, forwards and backwards in turn. The same start
 * always gets the same programme. `share`: how fast, compared with the test.
 */
export function motorFor(seed: number, share = 1): (seconds: number) => number {
  const rng = new Rng(mixSeed(seed, 41));
  const points: [number, number][] = [[0, 0]];
  let way = rng.uniform() < 0.5 ? 1 : -1;
  while (points.at(-1)![0] < 40) {
    points.push([points.at(-1)![0] + rng.range(P.between[0], P.between[1]), way * share * P.motorSpeed * rng.range(P.slowest, 1)]);
    way = -way;
  }
  return (t) => {
    const i = points.findIndex(([at]) => at > t);
    if (i < 1) return 0;
    const [[t0, a], [t1, b]] = [points[i - 1]!, points[i]!];
    return a + ((b - a) * (t - t0)) / (t1 - t0);
  };
}
const logFor = (level: RollLevel, seed: number, help: number): LogKind =>
  level.log === 'locked' ? 'locked' : level.log === 'heavy' ? { drag: P.heavyDrag } : level.log === 'free' ? { drag: LOG.drag } : { motor: motorFor(seed, 1 - help) };

type RollWeights = Record<'alive' | 'upright' | 'top' | 'tread' | 'jerk' | 'effort', number>;

/** The basics: one person alone on the log. In the first three levels `help` is a sling, in level 4 a slower motor. */
export class RollAttempts implements EventSim {
  readonly people = 1;
  readonly brain = ROLL_BRAIN;
  readonly sim: RollSim;
  private readonly senses: Senses;
  private readonly last = new Float64Array(ROLL_MOVES);

  constructor(mj: MainModule, place: Place = 0) {
    this.sim = new RollSim(mj, [place]);
    this.senses = new Senses(this.sim);
  }

  run([actor, ...others]: readonly Actor[], seed: number, opt: AttemptOptions): AttemptResult {
    if (!actor || others.length) throw new Error('the basics are for one person');
    const { sim, senses, last } = this;
    const level = levelAt(ROLL_LEVELS, opt.level);
    const help = opt.help ?? 0;
    const w = opt.weights as RollWeights;
    const before = sim.totalSteps;
    sim.reset(seed, logFor(level, seed, help), level.log === 'motor' ? 0 : help);
    senses.begin();
    const me = senses.people[0]!;
    const judge = new RollJudge(level);
    const parts = { alive: 0, upright: 0, top: 0, tread: 0, jerk: 0, effort: 0 } satisfies RewardParts;
    const total = (): number => parts.alive + parts.upright + parts.top + parts.tread + parts.jerk + parts.effort;
    const frames: Float32Array[] = opt.record ? [sim.qposCopy()] : [];
    last.fill(0);
    let [steps, maxDepth, scored, work, turned, fastest] = [0, 0, 0, 0, 0, 0];
    let alive = true;
    for (let i = 0; i < Math.round(level.timeLimit / CONTROL_DT) && alive; i++) {
      senses.feel();
      const obs = senses.look(0, last, help);
      if (opt.obsStats) noteSeen(opt.obsStats, obs);
      const a = actor.act(obs);
      let jerk = 0;
      for (let k = 0; k < ROLL_MOVES; k++) {
        jerk += (a[k]! - last[k]!) ** 2;
        last[k] = a[k]!;
      }
      sim.move(0, a);
      for (let k = 0; k < STEPS_PER_ACTION && alive; k++) {
        sim.stepOnce();
        senses.measure();
        alive = judge.step(me, senses.log);
        steps++;
        maxDepth = Math.max(maxDepth, senses.log.depth);
        turned += Math.abs(senses.log.speed) * TIMESTEP;
        fastest = Math.max(fastest, Math.abs(senses.log.speed));
        for (let j = 0; j < PERSON_JOINTS.length; j++) {
          const power = senses.force[j]! * senses.qvel[sim.speedAt[j]!]!;
          if (power > 0) work += power * TIMESTEP;
        }
        if (opt.record && Math.floor(steps * TIMESTEP * 30) > Math.floor((steps - 1) * TIMESTEP * 30)) frames.push(sim.qposCopy());
      }
      if (!alive) {
        for (const x of opt.witnesses ?? []) x.reward(0);
        break;
      }
      parts.alive += w.alive * CONTROL_DT;
      parts.upright += w.upright * bell((1 - senses.xmat[9 * sim.chest[0]! + 8]!) / 0.1) * CONTROL_DT;
      parts.top += w.top * bell(senses.com[3 * sim.pelvis[0]!]! / 0.08) * CONTROL_DT;
      if (level.tread) parts.tread += w.tread * Math.min(1, Math.abs(senses.log.speed) / 0.75) * CONTROL_DT;
      let effort = 0;
      for (let j = 0; j < PERSON_JOINTS.length; j++) effort += (senses.force[j]! / TORQUE_LIMIT[j]!) ** 2;
      parts.jerk -= (w.jerk * jerk * CONTROL_DT) / ROLL_MOVES;
      parts.effort -= (w.effort * effort * CONTROL_DT) / PERSON_JOINTS.length;
      const now = total();
      for (const x of opt.witnesses ?? []) x.reward(now - scored);
      scored = now;
      if (judge.success && opt.stopOnSuccess) break;
    }
    for (const x of opt.witnesses ?? []) x.end(senses.look(0, last, help), !alive);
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
      /** turned: how far the log has turned, in radians. steps: how often a foot was put down. */
      facts: { help, steps: judge.watch.steps, turned, fastest, work },
      frames,
    };
  }
}

export interface RollMatch extends RollVerdict {
  seed: number;
  physicsSteps: number;
  steps: [number, number];
  /** How often the log changed its direction, and its highest speed. */
  turns: number;
  fastest: number;
  maxDepth: number;
  /** 30 fps states of everything, only when recording, and the speed of the log at the same moments. */
  frames: Float32Array[];
  speeds: number[];
}
/** Two people on the same log. A stands in place 0. */
export class RollDuels {
  readonly sim: RollSim;
  readonly senses: Senses;
  readonly last = [new Float64Array(ROLL_MOVES), new Float64Array(ROLL_MOVES)];

  constructor(mj: MainModule) {
    this.sim = new RollSim(mj, [0, 1]);
    this.senses = new Senses(this.sim);
  }

  match(actors: readonly [Actor, Actor], seed: number, record = false): RollMatch {
    const { sim, senses, last } = this;
    const before = sim.totalSteps;
    sim.reset(seed);
    senses.begin();
    const judge = new RollDuelJudge();
    const people = senses.people as readonly [Roller, Roller];
    const frames: Float32Array[] = record ? [sim.qposCopy()] : [];
    const speeds: number[] = record ? [sim.speed] : [];
    for (const l of last) l.fill(0);
    let [steps, fastest, maxDepth, going] = [0, 0, 0, true];
    while (going) {
      // Both look before either of them moves.
      if (steps % STEPS_PER_ACTION === 0) {
        senses.feel();
        const seen = last.map((l, w) => senses.look(w, l, 0));
        actors.forEach((actor, w) => {
          const a = actor.act(seen[w]!);
          for (let k = 0; k < ROLL_MOVES; k++) last[w]![k] = a[k]!;
          sim.move(w, a);
        });
      }
      sim.stepOnce();
      senses.measure();
      steps++;
      going = judge.step(people, senses.log);
      fastest = Math.max(fastest, Math.abs(senses.log.speed));
      maxDepth = Math.max(maxDepth, senses.log.depth);
      if (record && Math.floor(steps * TIMESTEP * 30) > Math.floor((steps - 1) * TIMESTEP * 30)) {
        frames.push(sim.qposCopy());
        speeds.push(sim.speed);
      }
    }
    return { ...judge.verdict!, seed, physicsSteps: sim.totalSteps - before, steps: [judge.watch[0].steps, judge.watch[1].steps], turns: judge.turns, fastest, maxDepth, frames, speeds };
  }
}
