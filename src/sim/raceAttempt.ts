// The three-legged race, one attempt: both people look 50 times a second and decide for themselves,
// the physics and the judge run 250 times a second. The score is shared: they succeed or fail together.
import type { MainModule } from '@mujoco/mujoco';
import { type Actor, type AttemptOptions, type AttemptResult, type EventSim, type RewardParts, noteSeen } from './attempt.ts';
import { LEN, STEPS_PER_ACTION, TIMESTEP } from './chairModel.ts';
import { Rng, mixSeed, onCircle } from './det.ts';
import { levelAt } from './judge.ts';
import { PERSON_JOINTS } from './pairBody.ts';
import type { BrainShape } from './policy.ts';
import { RACE_LEVELS, RACE_RULES as R, RaceJudge, type RaceMeasurement } from './raceJudge.ts';
import { HALF_APART, raceSensor } from './raceModel.ts';
import { DRIVES, RACE_MOVES, RaceSim } from './raceSim.ts';

const CONTROL_DT = STEPS_PER_ACTION * TIMESTEP;
const ONE_WEIGHT = 60 * 9.81;
const JOINTS = PERSON_JOINTS.length;
const TORQUE_LIMIT = PERSON_JOINTS.map((j) => Math.max(j.neg, j.pos));
const WHO = [0, 1] as const;
const FEET = [0, 1, 2, 3] as const;
/** Everything is described from the side of the partner: plus is towards the partner. B is a mirrored A. */
const PARTNER_SIDE = [-1, 1] as const;
/**
 * Walking needs more than sitting: 78 numbers in, 16 movements out, and a bigger brain in between. Untrained
 * brains begin with small movements: with big ones, the band tears within half a second and nobody learns anything.
 * Full movements are smaller here than on the chair (REACH in raceSim.ts), so varying them by the same angle is a larger share.
 */
export const RACE_BRAIN: BrainShape = { obs: 78, hidden: 64, act: RACE_MOVES, moves: RACE_MOVES, first: 0.1, vary: 0.3 };

const S = {
  foot: ['a_foot_l', 'a_foot_r', 'b_foot_r', 'b_foot_l'].map(raceSensor),
  all: ['a_all', 'b_all'].map(raceSensor),
  depth: ['a_depth', 'b_depth', 'between'].map(raceSensor),
};
const TOE = LEN.foot * 0.74;
const HEEL = -LEN.foot * 0.26;
const HALF_SOLE = 0.045;

/** Live windows into WASM memory. They go stale if that memory grows, so they are re-read when needed. */
class Views {
  qpos!: Float64Array;
  qvel!: Float64Array;
  xpos!: Float64Array;
  xmat!: Float64Array;
  sensors!: Float64Array;
  force!: Float64Array;
  private readonly sim: RaceSim;
  constructor(sim: RaceSim) {
    this.sim = sim;
    this.read();
  }
  private read(): void {
    const d = this.sim.data;
    this.qpos = d.qpos as Float64Array;
    this.qvel = d.qvel as Float64Array;
    this.xpos = d.xpos as Float64Array;
    this.xmat = d.xmat as Float64Array;
    this.sensors = d.sensordata as Float64Array;
    this.force = d.actuator_force as Float64Array;
  }
  refresh(): void {
    if (this.qpos.length === 0) this.read();
  }
}
const bell = (x: number): number => 1 / (1 + x * x); // 1 at 0, falls to 0 on both sides, never quite flat

export class RaceAttempts implements EventSim {
  readonly people = 2;
  readonly brain = RACE_BRAIN;
  readonly sim: RaceSim;
  private readonly v: Views;
  private readonly obs = WHO.map(() => new Float64Array(RACE_BRAIN.obs));
  private readonly lastMove = WHO.map(() => new Float64Array(RACE_MOVES));
  /** Where heel and toes of every foot touched the floor: x and y of both. */
  private readonly print = FEET.map(() => [0, 0, 0, 0]);
  private readonly wasDown = [false, false, false, false];
  /** Pull of the band on A along x, y and z. B feels the opposite. */
  private readonly band = [0, 0, 0];

  constructor(mj: MainModule) {
    this.sim = new RaceSim(mj);
    this.v = new Views(this.sim);
  }

  private measure(m: RaceMeasurement): void {
    const { xpos, xmat, sensors: s, qvel } = this.v;
    const { pelvis, chest, feet, data } = this.sim;
    let others = 0;
    for (const w of WHO) {
      const p = pelvis[w];
      m.x[w] = xpos[3 * p] as number;
      m.y[w] = xpos[3 * p + 1] as number;
      m.hip[w] = xpos[3 * p + 2] as number;
      m.up[w] = xmat[9 * chest[w] + 8] as number;
      others += (s[S.all[w] as number] as number) - (s[S.foot[2 * w] as number] as number) - (s[S.foot[2 * w + 1] as number] as number);
    }
    m.otherFloorContacts = others;
    for (const k of FEET) {
      const b = feet[k] as number;
      const at = (along: number, axis: number): number => xpos[3 * b + axis]! + along * xmat[9 * b + 3 * axis]! - LEN.ankleHeight * xmat[9 * b + 3 * axis + 2]!;
      const down = s[S.foot[k] as number]! > 0;
      m.down[k] = down;
      m.sole[k] = Math.min(at(TOE, 2), at(HEEL, 2)) - HALF_SOLE * Math.abs(xmat[9 * b + 7]!);
      const now = [at(HEEL, 0), at(HEEL, 1), at(TOE, 0), at(TOE, 1)];
      const print = this.print[k] as number[];
      if (down && !this.wasDown[k]) now.forEach((x, i) => (print[i] = x));
      this.wasDown[k] = down;
      // Rolling from the heel to the toes is walking. Only if both have moved, the foot has slid.
      const moved = (i: number): number => Math.sqrt((now[i]! - print[i]!) ** 2 + (now[i + 1]! - print[i + 1]!) ** 2);
      m.slide[k] = down ? Math.min(moved(0), moved(2)) : 0;
    }
    // The three rows for the band come first in the engine's list of forces.
    const f = data.efc_force as Float64Array;
    for (let i = 0; i < 3; i++) this.band[i] = f[i] as number;
    m.pull = Math.sqrt(this.band[0]! ** 2 + this.band[1]! ** 2 + this.band[2]! ** 2);
    m.overlap = -Math.min(0, ...S.depth.map((i) => s[i] as number));
    let top = 0;
    for (let i = 0; i < qvel.length; i++) {
      const a = Math.abs(qvel[i] as number);
      if (!(a <= top)) top = a; // NaN gets through on purpose
    }
    m.topSpeed = top;
  }

  /**
   * What one person knows: the own body, the pull of the band, where the partner is and how the partner leans,
   * and the "one, two" that both can hear. `beat`: sine and cosine of it.
   */
  private observe(w: 0 | 1, m: RaceMeasurement, beat: readonly [number, number], speed: number, help: number): Float64Array {
    const { qpos, qvel, xmat, sensors: s } = this.v;
    const { pelvis, chest, angleAt, speedAt } = this.sim;
    const o = this.obs[w] as Float64Array;
    const side = PARTNER_SIDE[w];
    const other = (1 - w) as 0 | 1;
    const p = 9 * pelvis[w];
    const c = 9 * chest[w];
    const pc = 9 * chest[other];
    const v = w * (6 + JOINTS); // where this person's speeds start
    const u = other * (6 + JOINTS);
    let i = 0;
    o[i++] = xmat[p + 2] as number; // pelvis leans forwards
    o[i++] = side * (xmat[p + 5] as number); // and towards the partner
    o[i++] = xmat[p + 8] as number;
    o[i++] = side * (xmat[p + 3] as number); // it is turned towards the partner
    o[i++] = -side * (qvel[v + 3] as number); // how fast it tips and turns
    o[i++] = qvel[v + 4] as number;
    o[i++] = side * (qvel[v + 5] as number);
    o[i++] = qvel[v] as number; // how fast it moves
    o[i++] = side * (qvel[v + 1] as number);
    o[i++] = qvel[v + 2] as number;
    o[i++] = m.hip[w];
    o[i++] = side * m.y[w] + HALF_APART; // how far it is from its own place in the lane
    o[i++] = xmat[c + 2] as number; // the chest leans
    o[i++] = side * (xmat[c + 5] as number);
    for (const d of DRIVES[w]!) o[i++] = d.sign * ((qpos[angleAt[d.joint] as number] as number) - d.rest);
    for (const d of DRIVES[w]!) o[i++] = d.sign * (qvel[speedAt[d.joint] as number] as number);
    for (const x of this.lastMove[w] as Float64Array) o[i++] = x;
    // How hard the free foot and the tied foot push along the track. (Not the weight on them: see D-074.)
    o[i++] = (s[(S.foot[2 * w] as number) + 1] as number) / ONE_WEIGHT;
    o[i++] = (s[(S.foot[2 * w + 1] as number) + 1] as number) / ONE_WEIGHT;
    o[i++] = m.x[other] - m.x[w];
    o[i++] = side * (m.y[other] - m.y[w]) - 2 * HALF_APART;
    o[i++] = m.hip[other] - m.hip[w];
    o[i++] = (qvel[u] as number) - (qvel[v] as number);
    o[i++] = side * ((qvel[u + 1] as number) - (qvel[v + 1] as number));
    o[i++] = xmat[pc + 2] as number; // the partner leans
    o[i++] = -side * (xmat[pc + 5] as number);
    const pull = w === 0 ? 1 : -1;
    o[i++] = (pull * this.band[0]!) / R.maxPull;
    o[i++] = (pull * side * this.band[1]!) / R.maxPull;
    o[i++] = (pull * this.band[2]!) / R.maxPull;
    o[i++] = beat[0];
    o[i++] = beat[1];
    o[i++] = speed;
    o[i++] = help;
    return o;
  }

  run(actors: readonly Actor[], seed: number, opt: AttemptOptions): AttemptResult {
    if (actors.length !== 2) throw new Error('this event needs two people');
    const { sim, v } = this;
    const level = levelAt(RACE_LEVELS, opt.level);
    const help = opt.help ?? 0;
    const w = opt.weights as Record<'alive' | 'upright' | 'rhythm' | 'step' | 'speed' | 'straight' | 'together' | 'slip' | 'jerk' | 'effort', number>;
    const before = sim.totalSteps;
    sim.reset(seed, help);
    v.refresh();
    const judge = new RaceJudge(level);
    const m: RaceMeasurement = {
      x: [0, 0], y: [0, 0], hip: [0, 0], up: [1, 1],
      sole: [0, 0, 0, 0], down: [true, true, true, true], slide: [0, 0, 0, 0],
      otherFloorContacts: 0, pull: 0, overlap: 0, topSpeed: 0,
    };
    const parts = { alive: 0, upright: 0, rhythm: 0, step: 0, speed: 0, straight: 0, together: 0, slip: 0, jerk: 0, effort: 0 } satisfies RewardParts;
    const total = (): number => parts.alive + parts.upright + parts.rhythm + parts.step + parts.speed + parts.straight + parts.together + parts.slip + parts.jerk + parts.effort;
    const frames: Float32Array[] = opt.record ? [sim.qposCopy()] : [];
    for (const last of this.lastMove) last.fill(0);
    this.wasDown.fill(false);
    this.measure(m);
    // "One" is for the free legs or for the tied legs: whoever counts decides, and both hear it.
    const first = new Rng(mixSeed(seed, 17)).uniform() < 0.5 ? 0 : 0.5;
    const beatAt = (t: number): readonly [number, number] => (level.beat === 0 ? [0, 0] : onCircle(t / level.beat + first));
    const work = [0, 0];
    let [steps, maxOverlap, maxPull, scored, finish, startX] = [0, 0, 0, 0, 0, 0];
    startX = (m.x[0] + m.x[1]) / 2;
    let alive = true;
    for (let i = 0; i < Math.round(level.timeLimit / CONTROL_DT) && alive; i++) {
      const beat = beatAt(i * CONTROL_DT);
      let jerk = 0;
      // Both look before either of them moves.
      for (const who of WHO) this.observe(who, m, beat, level.speed, help);
      for (const who of WHO) {
        const obs = this.obs[who] as Float64Array;
        if (opt.obsStats) noteSeen(opt.obsStats, obs);
        const a = (actors[who] as Actor).act(obs);
        const last = this.lastMove[who] as Float64Array;
        for (let k = 0; k < RACE_MOVES; k++) {
          jerk += ((a[k] as number) - (last[k] as number)) ** 2;
          last[k] = a[k] as number;
        }
        sim.move(who, a);
      }
      const slidBefore = [...m.slide];
      for (let k = 0; k < STEPS_PER_ACTION && alive; k++) {
        sim.stepOnce();
        v.refresh();
        this.measure(m);
        alive = judge.step(m);
        steps++;
        maxOverlap = Math.max(maxOverlap, m.overlap);
        maxPull = Math.max(maxPull, judge.strain);
        if (level.task === 'metres' && finish === 0 && Math.min(...m.x) >= level.goal) finish = steps * TIMESTEP;
        for (let j = 0; j < 2 * JOINTS; j++) {
          const power = (v.force[j] as number) * (v.qvel[sim.speedAt[j] as number] as number);
          if (power > 0) work[j < JOINTS ? 0 : 1]! += power * TIMESTEP;
        }
        if (opt.record && Math.floor(steps * TIMESTEP * 30) > Math.floor((steps - 1) * TIMESTEP * 30)) frames.push(sim.qposCopy());
      }
      if (!alive) {
        for (const x of opt.witnesses ?? []) x.reward(0);
        break;
      }
      parts.alive += w.alive * CONTROL_DT;
      parts.upright += w.upright * bell((1 - Math.min(...m.up)) / 0.03) * CONTROL_DT; // half of it at 14 degrees
      // On "one" the free feet are up and the tied feet carry both, on "two" the other way round.
      const swing = beat[0];
      let [rhythm, lift] = [0, 0];
      for (const k of FEET) {
        const up = (k % 2 === 0 ? swing : -swing) * (level.beat === 0 ? 0 : 1); // 1: should be up, -1: should stand
        if (level.beat === 0) rhythm += m.down[k] ? 0.25 : 0;
        else {
          rhythm += 0.25 * up * (m.down[k] ? -1 : 1);
          if (up > 0) lift += 0.5 * up * Math.max(0, Math.min(1, m.sole[k]! / 0.08));
        }
      }
      parts.rhythm += w.rhythm * rhythm * CONTROL_DT;
      parts.step += w.step * lift * CONTROL_DT;
      let [speed, aside, turned] = [0, 0, 0];
      for (const who of WHO) {
        const at = who * (6 + JOINTS);
        speed += 0.5 * bell(((v.qvel[at] as number) - level.speed) / 0.25);
        aside += 0.5 * Math.abs((m.y[0] + m.y[1]) / 2);
        turned += 0.5 * Math.abs(v.xmat[9 * sim.pelvis[who] + 3] as number);
      }
      parts.speed += w.speed * speed * CONTROL_DT;
      parts.straight -= w.straight * (aside + turned) * CONTROL_DT;
      parts.together -= w.together * Math.abs(m.x[0] - m.x[1]) * CONTROL_DT;
      let slip = 0;
      for (const k of FEET) if (m.down[k]) slip += Math.max(0, m.slide[k]! - slidBefore[k]!);
      let effort = 0;
      for (let j = 0; j < 2 * JOINTS; j++) effort += ((v.force[j] as number) / (TORQUE_LIMIT[j % JOINTS] as number)) ** 2;
      parts.slip -= w.slip * slip; // metres, not metres per second
      parts.jerk -= (w.jerk * jerk * CONTROL_DT) / (2 * RACE_MOVES);
      parts.effort -= (w.effort * effort * CONTROL_DT) / (2 * JOINTS);
      const now = total();
      for (const x of opt.witnesses ?? []) x.reward(now - scored);
      scored = now;
      if (judge.success && opt.stopOnSuccess) break;
    }
    const end = beatAt(steps * TIMESTEP);
    opt.witnesses?.forEach((x, who) => x.end(alive ? this.observe(who as 0 | 1, m, end, level.speed, help) : (this.obs[who] as Float64Array), !alive));
    const both = (work[0] as number) + (work[1] as number);
    const duration = steps * TIMESTEP;
    return {
      seed,
      score: total(),
      parts,
      seconds: judge.reached,
      success: judge.success,
      failed: judge.failed,
      duration,
      physicsSteps: sim.totalSteps - before,
      maxOverlap,
      pushes: [],
      /** help: share of the weight carried by the sling. finish: seconds until both had crossed the line, 0 if they did not. */
      facts: { help, steps: judge.stepsTogether, speed: ((m.x[0] + m.x[1]) / 2 - startX) / duration, finish, shareA: both > 0 ? (work[0] as number) / both : 0.5, work: both, maxPull },
      frames,
    };
  }
}
