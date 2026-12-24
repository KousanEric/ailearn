// "Back to back", one attempt: both people look 50 times a second and decide for themselves,
// the physics and the judge run 250 times a second. The score is shared: they succeed or fail together.
import type { MainModule } from '@mujoco/mujoco';
import { type Actor, type AttemptOptions, type AttemptResult, type EventSim, type RewardParts, noteSeen } from './attempt.ts';
import { BACKS_LEVELS, BACKS_RULES as R, BacksJudge, type BacksMeasurement } from './backsJudge.ts';
import { BACKS_DEPTHS } from './backsModel.ts';
import { BacksSim, sensorAt } from './backsSim.ts';
import { STEPS_PER_ACTION, TIMESTEP } from './chairModel.ts';
import { levelAt } from './judge.ts';
import { BENDING, PERSON_JOINTS } from './pairBody.ts';
import { OBS_SIZE, SITTING_BRAIN } from './policy.ts';

const CONTROL_DT = STEPS_PER_ACTION * TIMESTEP;
const ONE_WEIGHT = 60 * 9.81;
const JOINTS = PERSON_JOINTS.length;
const TORQUE_LIMIT = PERSON_JOINTS.map((j) => Math.max(j.neg, j.pos));
/** A faces along x, B the other way. */
const FACING = [1, -1] as const;
const WHO = [0, 1] as const;
const MOVES = SITTING_BRAIN.moves;

const S = {
  foot: ['a_foot_l', 'a_foot_r', 'b_foot_l', 'b_foot_r'].map(sensorAt),
  bottom: ['a_bottom', 'b_bottom'].map(sensorAt),
  all: ['a_all', 'b_all'].map(sensorAt),
  backs: sensorAt('backs'),
  depth: BACKS_DEPTHS.map(sensorAt),
};
/** The person sits this high at the start, and stands about this high when the job is done. */
const LOW = 0.083;
const HIGH = 0.79;
/** What the bottom carries while sitting still, newtons. The feet carry the rest of the weight. */
const SITTING_LOAD = 0.84 * ONE_WEIGHT;

/** Live windows into WASM memory. They go stale if that memory grows, so they are re-read when needed. */
class Views {
  qpos!: Float64Array;
  qvel!: Float64Array;
  xpos!: Float64Array;
  xmat!: Float64Array;
  com!: Float64Array;
  sensors!: Float64Array;
  force!: Float64Array;
  private readonly sim: BacksSim;
  constructor(sim: BacksSim) {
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
  refresh(): void {
    if (this.qpos.length === 0) this.read();
  }
}
const size3 = (a: Float64Array, i: number): number => Math.sqrt((a[i] as number) ** 2 + (a[i + 1] as number) ** 2 + (a[i + 2] as number) ** 2);
const share = (x: number): number => Math.max(0, Math.min(1, x));

export class BacksAttempts implements EventSim {
  readonly people = 2;
  readonly brain = SITTING_BRAIN;
  readonly sim: BacksSim;
  private readonly v: Views;
  private readonly obs = WHO.map(() => new Float64Array(OBS_SIZE));
  private readonly lastMove = WHO.map(() => new Float64Array(MOVES));
  private readonly lastCom = [0, 0];

  constructor(mj: MainModule) {
    this.sim = new BacksSim(mj);
    this.v = new Views(this.sim);
  }

  private measure(m: BacksMeasurement): void {
    const { xpos, xmat, sensors: s, qvel } = this.v;
    const { pelvis, chest } = this.sim;
    let others = 0;
    for (const w of WHO) {
      const p = pelvis[w];
      const z = xpos[3 * p + 2] as number;
      m.hip[w] = z;
      // The bottom is a rounded bar across the hips, 2 cm behind the joints.
      m.bottom[w] = z - 0.02 * (xmat[9 * p + 6] as number) - 0.08 * Math.abs(xmat[9 * p + 7] as number) - 0.075;
      m.up[w] = xmat[9 * chest[w] + 8] as number;
      others += (s[S.all[w] as number] as number) - (s[S.bottom[w] as number] as number) - (s[S.foot[2 * w] as number] as number) - (s[S.foot[2 * w + 1] as number] as number);
    }
    m.otherFloorContacts = others;
    m.backsTouch = (s[S.backs] as number) > 0;
    // The rows for the two links come first in the engine's list of forces, three for each.
    const f = this.sim.data.efc_force as Float64Array;
    m.pull[0] = size3(f, 0);
    m.pull[1] = size3(f, 3);
    m.overlap = -Math.min(0, ...S.depth.map((i) => s[i] as number));
    let top = 0;
    for (let i = 0; i < qvel.length; i++) {
      const a = Math.abs(qvel[i] as number);
      if (!(a <= top)) top = a; // NaN gets through on purpose
    }
    m.topSpeed = top;
  }

  /** What one person knows: the own body, the push in the back, the pull at the elbows, and where the partner is. */
  private observe(w: 0 | 1, m: BacksMeasurement, strain: number): Float64Array {
    const { qpos, qvel, xpos, xmat, com, sensors: s } = this.v;
    const { pelvis, chest, feet, angleAt, speedAt } = this.sim;
    const o = this.obs[w] as Float64Array;
    const p = pelvis[w];
    const c = chest[w];
    const other = (1 - w) as 0 | 1;
    const f = FACING[w];
    const free = w * (6 + JOINTS); // where this person's speeds start
    const ankles = ((xpos[3 * (feet[2 * w] as number)] as number) + (xpos[3 * (feet[2 * w + 1] as number)] as number)) / 2;
    const cx = f * ((com[3 * p] as number) - ankles);
    let i = 0;
    o[i++] = f * (xmat[9 * p + 2] as number); // pelvis leans forwards
    o[i++] = xmat[9 * p + 8] as number;
    o[i++] = qvel[free + 4] as number; // and how fast
    o[i++] = f * (xmat[9 * c + 2] as number); // the chest too
    o[i++] = m.up[w];
    o[i++] = m.hip[w];
    o[i++] = qvel[free + 2] as number;
    o[i++] = f * (qvel[free] as number);
    o[i++] = cx; // centre of mass, seen from the ankles
    o[i++] = (cx - (this.lastCom[w] as number)) / CONTROL_DT;
    o[i++] = size3(s, (S.foot[2 * w] as number) + 1) / ONE_WEIGHT;
    o[i++] = size3(s, (S.foot[2 * w + 1] as number) + 1) / ONE_WEIGHT;
    o[i++] = size3(s, S.backs + 1) / ONE_WEIGHT;
    o[i++] = m.hip[other];
    o[i++] = -f * (xmat[9 * chest[other] + 2] as number); // the partner leans forwards, seen from the partner
    o[i++] = strain / R.maxPull;
    const at = w * JOINTS;
    for (let k = 0; k < BENDING; k++) o[i++] = qpos[angleAt[at + k] as number] as number;
    for (let k = 0; k < BENDING; k++) o[i++] = qvel[speedAt[at + k] as number] as number;
    this.lastCom[w] = cx;
    return o;
  }

  run(actors: readonly Actor[], seed: number, opt: AttemptOptions): AttemptResult {
    if (actors.length !== 2) throw new Error('this event needs two people');
    const { sim, v } = this;
    const level = levelAt(BACKS_LEVELS, opt.level);
    const w = opt.weights as Record<'alive' | 'light' | 'rise' | 'backs' | 'upright' | 'level' | 'slip' | 'jerk' | 'effort', number>;
    const before = sim.totalSteps;
    sim.reset(seed, level.unequal);
    v.refresh();
    const judge = new BacksJudge(level);
    const m: BacksMeasurement = { hip: [0, 0], bottom: [0, 0], up: [1, 1], otherFloorContacts: 0, backsTouch: true, pull: [0, 0], overlap: 0, topSpeed: 0 };
    const parts = { alive: 0, light: 0, rise: 0, backs: 0, upright: 0, level: 0, slip: 0, jerk: 0, effort: 0 } satisfies RewardParts;
    const total = (): number => parts.alive + parts.light + parts.rise + parts.backs + parts.upright + parts.level + parts.slip + parts.jerk + parts.effort;
    const frames: Float32Array[] = opt.record ? [sim.qposCopy()] : [];
    for (const last of this.lastMove) last.fill(0);
    this.measure(m);
    for (const who of WHO) this.observe(who, m, 0); // so that the first speed of the centre of mass is not a jump
    const work = [0, 0];
    let [steps, maxOverlap, topHip, maxPull, scored] = [0, 0, 0, 0, 0];
    let alive = true;
    for (let i = 0; i < Math.round(level.timeLimit / CONTROL_DT) && alive; i++) {
      let jerk = 0;
      // Both look before either of them moves.
      for (const who of WHO) this.observe(who, m, judge.strain);
      for (const who of WHO) {
        const obs = this.obs[who] as Float64Array;
        if (opt.obsStats) noteSeen(opt.obsStats, obs);
        const a = (actors[who] as Actor).act(obs);
        const last = this.lastMove[who] as Float64Array;
        for (let k = 0; k < MOVES; k++) {
          jerk += ((a[k] as number) - (last[k] as number)) ** 2;
          last[k] = a[k] as number;
        }
        sim.move(who, a);
      }
      const load: [number, number] = [0, 0]; // on every single physics step: the force of a landing lasts only a moment
      for (let k = 0; k < STEPS_PER_ACTION && alive; k++) {
        sim.stepOnce();
        v.refresh();
        for (const who of WHO) load[who] += size3(v.sensors, (S.bottom[who] as number) + 1);
        this.measure(m);
        alive = judge.step(m);
        steps++;
        maxOverlap = Math.max(maxOverlap, m.overlap);
        maxPull = Math.max(maxPull, judge.strain);
        topHip = Math.max(topHip, Math.min(...m.hip));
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
      // Score. Points for getting off the floor begin before anybody has left it: "light" is the weight that the
      // bottom no longer carries. Hopping does not help, because every landing costs what the hop has earned.
      parts.alive += w.alive * CONTROL_DT;
      parts.light += w.light * (1 - Math.max(...load) / STEPS_PER_ACTION / SITTING_LOAD) * CONTROL_DT;
      // The rest is multiplied by the height of the lower one: sitting there earns next to nothing (D-049).
      const height = share((Math.min(...m.hip) - LOW) / (HIGH - LOW));
      parts.rise += w.rise * height * CONTROL_DT;
      if (m.backsTouch) parts.backs += w.backs * height * CONTROL_DT;
      const lean = share((Math.min(...m.up) - 0.8) / (0.97 - 0.8)); // 0 at 37 degrees, 1 at 14
      parts.upright += w.upright * share((Math.min(...m.hip) - 0.6) / (R.standingHip - 0.6)) * lean * CONTROL_DT;
      parts.level -= w.level * Math.abs(m.hip[0] - m.hip[1]) * CONTROL_DT;
      let slip = 0;
      let effort = 0;
      sim.feet.forEach((b, k) => {
        if ((v.sensors[S.foot[k] as number] as number) > 0) slip += Math.min(1, Math.abs(((v.xpos[3 * b] as number) - (this.footWas[k] as number)) / CONTROL_DT));
        this.footWas[k] = v.xpos[3 * b] as number;
      });
      for (let j = 0; j < 2 * JOINTS; j++) effort += ((v.force[j] as number) / (TORQUE_LIMIT[j % JOINTS] as number)) ** 2;
      parts.slip -= (w.slip * (i === 0 ? 0 : slip) * CONTROL_DT) / 4;
      parts.jerk -= (w.jerk * jerk * CONTROL_DT) / (2 * MOVES);
      parts.effort -= (w.effort * effort * CONTROL_DT) / (2 * JOINTS);
      const now = total();
      for (const x of opt.witnesses ?? []) x.reward(now - scored);
      scored = now;
      if (judge.success && opt.stopOnSuccess) break;
    }
    opt.witnesses?.forEach((x, who) => x.end(alive ? this.observe(who as 0 | 1, m, judge.strain) : (this.obs[who] as Float64Array), !alive));
    const both = (work[0] as number) + (work[1] as number);
    return {
      seed,
      score: total(),
      parts,
      seconds: judge.seconds,
      success: judge.success,
      failed: judge.failed,
      duration: steps * TIMESTEP,
      physicsSteps: sim.totalSteps - before,
      maxOverlap,
      pushes: [],
      /** shareA: how much of the lifting work was done by A. */
      facts: { shareA: both > 0 ? (work[0] as number) / both : 0.5, work: both, topHip, maxPull },
      frames,
    };
  }
  private readonly footWas = [0, 0, 0, 0];
}
