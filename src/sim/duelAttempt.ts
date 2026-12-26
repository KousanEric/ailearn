// The hopping duel: one attempt at the basics, alone, and one match of two. Everybody looks 50 times a second,
// the physics and the judge run 250 times a second. The brain sees the same 74 numbers in both.
import type { MainModule } from '@mujoco/mujoco';
import { type Actor, type AttemptOptions, type AttemptResult, type EventSim, type How, type RewardParts, noteSeen, placeFor, toTheEnd } from './attempt.ts';
import { LEN, STEPS_PER_ACTION, TIMESTEP } from './chairModel.ts';
import { Rng, mixSeed, onCircle } from './det.ts';
import { DUEL_RULES, DuelJudge, HOP_LEVELS, HOP_RULES as H, HopJudge, type Hopper, type Surroundings, type Verdict, hopper } from './duelJudge.ts';
import { RING, type Side, duelSensor } from './duelModel.ts';
import { DUEL_MOVES, DuelSim } from './duelSim.ts';
import { levelAt } from './judge.ts';
import { PERSON_JOINTS, PERSON_QVEL } from './pairBody.ts';
import type { BrainShape } from './policy.ts';

const CONTROL_DT = STEPS_PER_ACTION * TIMESTEP;
const ONE_WEIGHT = 60 * 9.81;
const TORQUE_LIMIT = PERSON_JOINTS.map((j) => Math.max(j.neg, j.pos));
const HALF_SOLE = 0.045;
const HEEL = -LEN.foot * 0.26;
const TOE = LEN.foot * 0.74;
const MID = (HEEL + TOE) / 2;
/** Untrained brains begin with small movements, as in the race, and for the same reason. */
/** Until level 3 there is nowhere to go: the next mark (senses 61 and 62) counts as varying by 1 m from the beginning. */
export const DUEL_BRAIN: BrainShape = { obs: 74, hidden: 64, act: DUEL_MOVES, moves: DUEL_MOVES, first: 0.1, vary: 0.3, least: { 61: 1, 62: 1 } };
/** Where to go, seen from the own foot: the next mark, or in a duel the opponent. */
export const GOAL_SENSES = [61, 63] as const;
/** The senses that are about the opponent: the first one, and the one after the last. All zero for somebody who is alone. */
export const OPPONENT_SENSES = [63, 73] as const;

const bell = (x: number): number => 1 / (1 + x * x);
const clamp = (x: number, a: number): number => Math.max(-a, Math.min(a, x));
const length = (x: number, y: number): number => Math.sqrt(x * x + y * y);

/** Reads the world: for the judge, and for everybody's own eyes. */
class Senses {
  readonly people: readonly Hopper[];
  readonly around: Surroundings = { overlap: 0, topSpeed: 0, touching: false };
  private readonly sim: DuelSim;
  private readonly at: { foot: number; held: number; all: number; head: number }[];
  private readonly depth: number[];
  private readonly bump: number;
  private readonly obs: readonly Float64Array[];
  /** Where heel and toes touched the floor. */
  private readonly print: number[][];
  private readonly wasDown: boolean[];
  private readonly headWas: number[][];
  private readonly headSpeed: number[][];
  qpos!: Float64Array;
  qvel!: Float64Array;
  xpos!: Float64Array;
  xmat!: Float64Array;
  com!: Float64Array;
  sensors!: Float64Array;
  force!: Float64Array;

  constructor(sim: DuelSim) {
    this.sim = sim;
    const n = sim.stands.length;
    const names = ['a', 'b'].slice(0, n);
    this.people = names.map(hopper);
    this.at = names.map((p) => ({ foot: duelSensor(`${p}_foot`, n), held: duelSensor(`${p}_held`, n), all: duelSensor(`${p}_all`, n), head: n === 2 ? duelSensor(`${p}_head`, n) : -1 }));
    this.depth = [...names.map((p) => `${p}_depth`), ...(n === 2 ? ['between'] : [])].map((s) => duelSensor(s, n));
    this.bump = n === 2 ? duelSensor('bump', n) : -1;
    this.obs = names.map(() => new Float64Array(DUEL_BRAIN.obs));
    this.print = names.map(() => [0, 0, 0, 0]);
    this.wasDown = names.map(() => false);
    this.headWas = names.map(() => [0, 0]);
    this.headSpeed = names.map(() => [0, 0]);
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
  /** WASM memory may have grown, and then the old windows into it are gone. */
  wake(): void {
    if (this.qpos.length === 0) this.read();
  }
  /** After everybody was put to a new place. */
  begin(): void {
    this.wake();
    this.wasDown.fill(false);
    this.sim.head.forEach((b, w) => {
      this.headWas[w] = [this.xpos[3 * b]!, this.xpos[3 * b + 1]!];
      this.headSpeed[w] = [0, 0];
    });
    this.measure();
  }

  /** Call after every physics step. */
  measure(): void {
    this.wake();
    const { sim, xpos, xmat, sensors: s, qvel, around } = this;
    const pulls = sim.data.efc_force as Float64Array;
    this.people.forEach((h, w) => {
      const at = this.at[w]!;
      const b = sim.foot[w]!;
      const spot = (along: number, axis: number): number => xpos[3 * b + axis]! + along * xmat[9 * b + 3 * axis]! - LEN.ankleHeight * xmat[9 * b + 3 * axis + 2]!;
      h.down = s[at.foot]! > 0;
      h.heldFootDown = s[at.held]! > 0;
      h.otherFloorContacts = s[at.all]! - s[at.foot]! - s[at.held]!;
      h.sole = Math.min(spot(TOE, 2), spot(HEEL, 2)) - HALF_SOLE * Math.abs(xmat[9 * b + 7]!);
      const now = [spot(HEEL, 0), spot(HEEL, 1), spot(TOE, 0), spot(TOE, 1)];
      const print = this.print[w]!;
      if (h.down && !this.wasDown[w]) now.forEach((x, i) => (print[i] = x));
      this.wasDown[w] = h.down;
      // Rolling over the toes is part of a hop. Only if heel and toes have both moved, the foot has slid.
      h.slide = h.down ? Math.min(length(now[0]! - print[0]!, now[1]! - print[1]!), length(now[2]! - print[2]!, now[3]! - print[3]!)) : 0;
      h.foot[0] = spot(MID, 0);
      h.foot[1] = spot(MID, 1);
      // The point of the sole that is closest to the middle of the ring.
      const u = clamp(-h.foot[0] * xmat[9 * b]! - h.foot[1] * xmat[9 * b + 3]!, LEN.foot / 2);
      const v = clamp(-h.foot[0] * xmat[9 * b + 1]! - h.foot[1] * xmat[9 * b + 4]!, HALF_SOLE);
      h.nearest = length(h.foot[0] + u * xmat[9 * b]! + v * xmat[9 * b + 1]!, h.foot[1] + u * xmat[9 * b + 3]! + v * xmat[9 * b + 4]!);
      // The rows for the hands come first in the engine's list of forces, three for each.
      for (const hand of [0, 1] as const) {
        const f = 6 * w + 3 * hand;
        h.grip[hand] = Math.sqrt(pulls[f]! ** 2 + pulls[f + 1]! ** 2 + pulls[f + 2]! ** 2);
      }
      const head = sim.head[w]!;
      const [was, speed] = [this.headWas[w]!, this.headSpeed[w]!];
      for (const axis of [0, 1]) {
        const x = xpos[3 * head + axis]!;
        speed[axis]! += ((x - was[axis]!) / TIMESTEP - speed[axis]!) * 0.2; // over the last 20 ms, not the jolt itself
        was[axis] = x;
      }
      h.headHit = 0;
      if (at.head >= 0 && s[at.head]! > 0) {
        const other = sim.chest[1 - w]!;
        const [dx, dy] = [xpos[3 * other]! - was[0]!, xpos[3 * other + 1]! - was[1]!];
        h.headHit = (speed[0]! * dx + speed[1]! * dy) / Math.max(0.01, length(dx, dy));
      }
    });
    around.touching = this.bump >= 0 && s[this.bump]! > 0;
    around.overlap = -Math.min(0, ...this.depth.map((i) => s[i]!));
    let top = 0;
    for (let i = 0; i < qvel.length; i++) {
      const a = Math.abs(qvel[i]!);
      if (!(a <= top)) top = a; // NaN gets through on purpose
    }
    around.topSpeed = top;
  }

  /**
   * What one person knows. Directions are ahead and sideways, seen from the own hips, and sideways is plus towards
   * the standing leg. So nobody knows which side of the ring is which, or whether the standing leg is the left one.
   * `goal`: the place to go to, or null: that is where the opponent is.
   */
  look(w: number, last: Float64Array, goal: readonly [number, number] | null, help: number): Float64Array {
    const { sim, xpos, xmat, qpos, qvel, com, sensors: s } = this;
    const o = this.obs[w]!;
    const h = this.people[w]!;
    const side = sim.stands[w] === 'l' ? 1 : -1;
    const p = sim.pelvis[w]!;
    const v = w * PERSON_QVEL;
    const n = Math.max(0.05, length(xmat[9 * p]!, xmat[9 * p + 3]!));
    const [ax, ay] = [xmat[9 * p]! / n, xmat[9 * p + 3]! / n];
    const ahead = (x: number, y: number): number => ax * x + ay * y;
    const aside = (x: number, y: number): number => side * (ax * y - ay * x);
    let i = 0;
    const put = (x: number, y: number): void => {
      o[i++] = ahead(x, y);
      o[i++] = aside(x, y);
    };
    o[i++] = xmat[9 * p + 6]!; // which way is up, seen from the hips
    o[i++] = side * xmat[9 * p + 7]!;
    o[i++] = xmat[9 * p + 8]!;
    o[i++] = side * qvel[v + 3]!; // how fast the hips tip and turn
    o[i++] = qvel[v + 4]!;
    o[i++] = side * qvel[v + 5]!;
    put(qvel[v]!, qvel[v + 1]!);
    o[i++] = qvel[v + 2]!;
    const c = 9 * sim.chest[w]!;
    put(xmat[c + 2]!, xmat[c + 5]!); // the chest leans
    o[i++] = xpos[3 * p + 2]!;
    put(com[3 * p]! - h.foot[0], com[3 * p + 1]! - h.foot[1]); // centre of mass, seen from the foot
    o[i++] = -s[this.at[w]!.foot + 3]! / ONE_WEIGHT; // the sensor gives the force of the foot on the floor: x, y, z
    o[i++] = h.sole;
    o[i++] = xpos[3 * sim.held[w]! + 2]!;
    const stand = side === 1 ? 0 : 1;
    o[i++] = h.grip[stand]! / DUEL_RULES.maxGrip;
    o[i++] = h.grip[1 - stand]! / DUEL_RULES.maxGrip;
    for (const d of sim.drives[w]!) o[i++] = d.sign * (qpos[sim.angleAt[d.joint]!]! - d.rest);
    for (const d of sim.drives[w]!) o[i++] = d.sign * qvel[sim.speedAt[d.joint]!]!;
    for (const x of last) o[i++] = x;
    put(-h.foot[0], -h.foot[1]); // the middle of the ring
    o[i++] = RING.radius - length(h.foot[0], h.foot[1]);
    const u = 1 - w;
    const other = sim.pelvis[u];
    const [gx, gy] = goal ?? (other === undefined ? h.foot : [xpos[3 * other]!, xpos[3 * other + 1]!]);
    put(gx - h.foot[0], gy - h.foot[1]);
    if (other === undefined) while (i < o.length - 1) o[i++] = 0;
    else {
      const q = u * PERSON_QVEL;
      const oc = 9 * sim.chest[u]!;
      const foot = this.people[u]!.foot;
      put(qvel[q]! - qvel[v]!, qvel[q + 1]! - qvel[v + 1]!);
      put(xmat[oc + 2]!, xmat[oc + 5]!); // the opponent leans
      put(foot[0] - h.foot[0], foot[1] - h.foot[1]);
      o[i++] = xpos[3 * other + 2]! - xpos[3 * p + 2]!;
      put(xmat[9 * other]!, xmat[9 * other + 3]!); // which way the opponent faces
      o[i++] = 1; // somebody is there
    }
    o[i++] = help;
    if (i !== o.length) throw new Error(`${i} numbers instead of ${o.length}`);
    return o;
  }
}

type HopWeights = Record<'alive' | 'upright' | 'spot' | 'air' | 'near' | 'mark' | 'slip' | 'jerk' | 'effort', number> & {
  /**
   * Seconds. The points for a mark and for the way to it are only safe when somebody has stayed up for so long after
   * landing on it. Whoever falls or lets go before has to give them back. Missing: they are safe at once, as in the
   * first two rounds, where two of the ways of practising learned to dive at the first mark (D-096).
   */
  steady?: number;
};

/** The marks on the floor for this attempt: each about a metre from the one before, all inside the ring. */
export function marksFor(seed: number, from: readonly [number, number], count: number): [number, number][] {
  const rng = new Rng(mixSeed(seed, 23));
  const marks: [number, number][] = [];
  let [x, y] = from;
  while (marks.length < count) {
    const far = rng.range(H.markStep[0], H.markStep[1]);
    const [sin, cos] = onCircle(rng.uniform());
    const next: [number, number] = [x + far * cos, y + far * sin];
    if (length(...next) > RING.radius - H.markMargin) continue;
    marks.push(next);
    [x, y] = next;
  }
  return marks;
}
/** Level 4: one push from any side. The same start always gets the same push. */
export function pushFor(seed: number): { at: number; x: number; y: number } {
  const rng = new Rng(mixSeed(seed, 29));
  const at = rng.range(H.pushAt[0], H.pushAt[1]);
  const force = rng.range(H.pushForce[0], H.pushForce[1]);
  const [sin, cos] = onCircle(rng.uniform());
  return { at, x: force * cos, y: force * sin };
}

/** Points for the way to a mark, which are lost again by whoever goes down before it is `steady` seconds since landing on it. */
export class UnsafePoints {
  private readonly steady: number;
  /** One for every mark that is not safe yet. The last one is the mark still to be reached. */
  private readonly ways: { near: number; safeAt: number }[] = [{ near: 0, safeAt: Infinity }];

  constructor(steady: number) {
    this.steady = steady;
  }
  /** `near`: points for getting closer just now. Returns how many marks have become safe. */
  step(t: number, near: number, landed: boolean): number {
    const { ways } = this;
    ways.at(-1)!.near += near;
    if (landed) {
      ways.at(-1)!.safeAt = t + this.steady;
      ways.push({ near: 0, safeAt: Infinity });
    }
    let safe = 0;
    for (; ways[0]!.safeAt <= t + 1e-9; safe++) ways.shift();
    return safe;
  }
  /** What somebody has to give back who goes down now. */
  get lost(): number {
    return this.ways.reduce((sum, way) => sum + way.near, 0);
  }
}

/** The basics: one person alone in the ring. */
export class HopAttempts implements EventSim {
  readonly people = 1;
  readonly brain = DUEL_BRAIN;
  readonly sim: DuelSim;
  private readonly senses: Senses;
  private readonly last = new Float64Array(DUEL_MOVES);

  constructor(mj: MainModule, stand: Side = 'l') {
    this.sim = new DuelSim(mj, [stand]);
    this.senses = new Senses(this.sim);
  }

  run(actors: readonly Actor[], seed: number, opt: AttemptOptions): AttemptResult {
    const [actor] = actors;
    if (actors.length !== 1 || !actor) throw new Error('the basics are for one person');
    const { sim, senses, last } = this;
    const level = levelAt(HOP_LEVELS, opt.level);
    const help = opt.help ?? 0;
    const w = opt.weights as HopWeights;
    const before = sim.totalSteps;
    sim.reset(seed, help);
    senses.begin();
    const me = senses.people[0]!;
    const start: [number, number] = [...me.foot];
    const judge = new HopJudge(level, start, level.task === 'marks' ? marksFor(seed, start, level.goal) : []);
    const push = level.push ? pushFor(seed) : null;
    const given: { at: number; force: number }[] = [];
    const parts = { alive: 0, upright: 0, spot: 0, air: 0, near: 0, mark: 0, slip: 0, jerk: 0, effort: 0 } satisfies RewardParts;
    const total = (): number => parts.alive + parts.upright + parts.spot + parts.air + parts.near + parts.mark + parts.slip + parts.jerk + parts.effort;
    const frames: Float32Array[] = opt.record ? [sim.qposCopy()] : [];
    last.fill(0);
    let [steps, maxOverlap, maxGrip, scored, work] = [0, 0, 0, 0, 0];
    let alive = true;
    const away = (): number => length(me.foot[0] - judge.next[0], me.foot[1] - judge.next[1]);
    const unsafe = w.steady ? new UnsafePoints(w.steady) : null;
    for (let i = 0; i < Math.round(level.timeLimit / CONTROL_DT) && alive; i++) {
      const obs = senses.look(0, last, judge.next, help);
      if (opt.obsStats) noteSeen(opt.obsStats, obs);
      const a = actor.act(obs);
      let jerk = 0;
      for (let k = 0; k < DUEL_MOVES; k++) {
        jerk += (a[k]! - last[k]!) ** 2;
        last[k] = a[k]!;
      }
      sim.move(0, a);
      const slid = me.slide;
      const [marks, far] = [judge.marks, away()];
      let air = 0;
      for (let k = 0; k < STEPS_PER_ACTION && alive; k++) {
        const t = steps * TIMESTEP;
        const pushed = push !== null && t >= push.at && t < push.at + H.pushTime;
        if (pushed && !given.length) given.push({ at: t, force: length(push.x, push.y) });
        sim.pushChest(0, pushed ? push.x : 0, pushed ? push.y : 0);
        sim.stepOnce();
        senses.measure();
        alive = judge.step(me, senses.around, push === null ? Infinity : t - push.at - H.pushTime);
        steps++;
        maxOverlap = Math.max(maxOverlap, senses.around.overlap);
        maxGrip = Math.max(maxGrip, judge.watch.strain);
        if (!me.down) air += Math.min(1, me.sole / 0.05) / STEPS_PER_ACTION;
        for (let j = 0; j < PERSON_JOINTS.length; j++) {
          const power = senses.force[j]! * senses.qvel[sim.speedAt[j]!]!;
          if (power > 0) work += power * TIMESTEP;
        }
        if (opt.record && Math.floor(steps * TIMESTEP * 30) > Math.floor((steps - 1) * TIMESTEP * 30)) frames.push(sim.qposCopy());
      }
      if (!alive) {
        if (unsafe) parts.near -= unsafe.lost;
        for (const x of opt.witnesses ?? []) x.reward(unsafe ? total() - scored : 0);
        break;
      }
      parts.alive += w.alive * CONTROL_DT;
      parts.upright += w.upright * bell((1 - senses.xmat[9 * sim.chest[0]! + 8]!) / 0.1) * CONTROL_DT;
      if (level.task === 'stand') parts.spot += w.spot * bell(length(me.foot[0] - start[0], me.foot[1] - start[1]) / 0.2) * CONTROL_DT;
      else parts.air += w.air * air * CONTROL_DT; // a hop is worth more the longer and higher it is, up to 5 cm
      if (level.task === 'marks') {
        // Metres closer to the mark. Going back and forth earns nothing.
        const near = w.near * (far - (judge.marks > marks ? 0 : away()));
        parts.near += near;
        const landed = judge.marks - marks;
        parts.mark += w.mark * (unsafe ? unsafe.step(steps * TIMESTEP, near, landed > 0) : landed);
      } else if (level.task === 'hop') parts.spot -= w.spot * length(me.foot[0] - start[0], me.foot[1] - start[1]) * CONTROL_DT;
      let effort = 0;
      for (let j = 0; j < PERSON_JOINTS.length; j++) effort += (senses.force[j]! / TORQUE_LIMIT[j]!) ** 2;
      if (me.down) parts.slip -= w.slip * Math.max(0, me.slide - slid);
      parts.jerk -= (w.jerk * jerk * CONTROL_DT) / DUEL_MOVES;
      parts.effort -= (w.effort * effort * CONTROL_DT) / PERSON_JOINTS.length;
      const now = total();
      for (const x of opt.witnesses ?? []) x.reward(now - scored);
      scored = now;
      if (judge.success && opt.stopOnSuccess) break;
    }
    for (const x of opt.witnesses ?? []) x.end(senses.look(0, last, judge.next, help), !alive);
    return {
      seed,
      score: total(),
      parts,
      seconds: judge.reached,
      success: judge.success,
      failed: judge.failed,
      duration: steps * TIMESTEP,
      physicsSteps: sim.totalSteps - before,
      maxOverlap,
      pushes: given,
      /** hops: how many real ones. row: seconds of hopping without a break at the end. streak: most hops without a break. */
      facts: { help, hops: judge.watch.allHops, row: judge.watch.hopping, streak: judge.watch.mostHops, marks: judge.marks, work, maxGrip },
      frames,
    };
  }
}

/** When exactly a match was won by a dodge. Breaking the rule about heads is always losing alone. */
export const HOW = {
  /** A charge: the standing foot came this much closer to where the other one stood, within `within` seconds. Falling over is not a charge. */
  charge: 0.5, // m
  /** A dodge: the winner has hopped this far away from that place. Standing still is not dodging. */
  away: 0.25, // m
  within: 1, // s
} as const;
/** Where both feet were, fifty times a second, since the last touch: [ax, ay, bx, by]. The last one is the moment of losing. */
export function dodged(path: readonly (readonly number[])[], winner: 0 | 1): boolean {
  const n = Math.round(HOW.within / CONTROL_DT);
  const [w, l] = [2 * winner, 2 - 2 * winner];
  const apart = (a: readonly number[], i: number, b: readonly number[], j: number): number => length(a[i]! - b[j]!, a[i + 1]! - b[j + 1]!);
  const end = path.length - 1;
  for (let from = Math.max(0, end - 2 * n); from < end; from++) {
    const was = path[from]!;
    if (apart(path[end]!, w, was, w) < HOW.away) continue;
    for (let to = Math.max(from + 1, end - n); to <= Math.min(end, from + n); to++) if (apart(was, l, was, w) - apart(path[to]!, l, was, w) >= HOW.charge) return true;
  }
  return false;
}

export interface Match extends Verdict {
  seed: number;
  /** null for a draw. */
  how: How | null;
  physicsSteps: number;
  bumps: number;
  separations: number;
  hops: [number, number];
  /** 30 fps states of both, only when recording. */
  frames: Float32Array[];
}
/** Two people in the ring. */
export class Duels {
  readonly sim: DuelSim;
  readonly senses: Senses;
  readonly last = [new Float64Array(DUEL_MOVES), new Float64Array(DUEL_MOVES)];

  constructor(mj: MainModule, stands: readonly [Side, Side] = ['l', 'l']) {
    this.sim = new DuelSim(mj, stands);
    this.senses = new Senses(this.sim);
  }

  /** The whole match at once, see `play`. */
  match(actors: readonly [Actor, Actor], seed: number, options?: Parameters<Duels['play']>[2]): Match {
    return toTheEnd(this.play(actors, seed, options));
  }
  /**
   * A little at a time: with `record`, it gives every picture (30 a second) as soon as it is calculated, and the result at
   * the end. `limit`: a draw after so many seconds. `moment` is called after every fiftieth of a second, and when it is over.
   */
  *play(actors: readonly [Actor, Actor], seed: number, { limit, record = false, moment }: { limit?: number; record?: boolean; moment?: (people: readonly [Hopper, Hopper]) => void } = {}): Generator<Float32Array, Match, void> {
    const { sim, senses, last } = this;
    const before = sim.totalSteps;
    sim.reset(seed);
    senses.begin();
    const judge = new DuelJudge(limit);
    const people = senses.people as readonly [Hopper, Hopper];
    for (const l of last) l.fill(0);
    let steps = 0;
    let [touched, fair] = [-Infinity, 0];
    let path: number[][] = [];
    if (record) yield sim.qposCopy();
    while (!judge.verdict) {
      // Both look before either of them moves.
      if (steps % STEPS_PER_ACTION === 0) {
        const seen = last.map((l, w) => senses.look(w, l, null, 0));
        actors.forEach((actor, w) => {
          const a = actor.act(seen[w]!);
          for (let k = 0; k < DUEL_MOVES; k++) last[w]![k] = a[k]!;
          sim.move(w, a);
        });
      }
      sim.stepOnce();
      senses.measure();
      steps++;
      if (judge.step(people, senses.around) === 'separate') {
        sim.takePlaces();
        senses.begin();
        for (const l of last) l.fill(0);
        path = [];
        touched = -Infinity;
      }
      // Nobody has lost yet: from the first loss on, only the time for a draw is still running.
      if (!judge.watch[0].lost && !judge.watch[1].lost) {
        if (senses.around.touching) {
          touched = steps;
          path = [];
        } else if (steps % STEPS_PER_ACTION === 0) path.push([...people[0].foot, ...people[1].foot]);
        fair = steps;
      }
      if (record && Math.floor(steps * TIMESTEP * 30) > Math.floor((steps - 1) * TIMESTEP * 30)) {
        yield sim.qposCopy();
        senses.wake(); // in the meantime, a match in another ring may have needed more memory
      }
      if (steps % STEPS_PER_ACTION === 0 || judge.verdict) moment?.(people);
    }
    const verdict = judge.verdict;
    const { winner } = verdict;
    const own = winner !== null && verdict.losses[1 - winner] === 'head';
    const how = winner === null ? null : own ? 'alone' : (fair - touched) * TIMESTEP < HOW.within ? 'knocked' : dodged(path, winner) ? 'dodged' : 'alone';
    return { ...verdict, seed, how, physicsSteps: sim.totalSteps - before, bumps: judge.bumps, separations: judge.separations, hops: [judge.watch[0].allHops, judge.watch[1].allHops], frames: [] };
  }
}

export type DuelWeights = Record<'win' | 'draw' | 'upright' | 'closer' | 'slip' | 'jerk' | 'effort', number>;

/** A match seen by one of the two: the one who learns. The other one is `opponent` and learns nothing from it. */
export class DuelAttempts implements EventSim {
  readonly people = 1;
  readonly brain = DUEL_BRAIN;
  readonly duels: Duels;

  constructor(mj: MainModule) {
    this.duels = new Duels(mj);
  }
  get sim(): DuelSim {
    return this.duels.sim;
  }

  run([actor]: readonly Actor[], seed: number, opt: AttemptOptions): AttemptResult {
    const { opponent } = opt;
    if (!actor || !opponent) throw new Error('a duel needs two people');
    const { sim, senses, last } = this.duels;
    const w = opt.weights as DuelWeights;
    const me = placeFor(seed);
    const before = new Float64Array(DUEL_MOVES);
    const parts = { win: 0, draw: 0, upright: 0, closer: 0, slip: 0, jerk: 0, effort: 0 } satisfies RewardParts;
    const total = (): number => parts.win + parts.draw + parts.upright + parts.closer + parts.slip + parts.jerk + parts.effort;
    let [scored, slid, far, waiting] = [0, 0, NaN, false];
    // What a movement was worth is known only when the next one begins, or when the match is over.
    const settle = (): void => {
      if (waiting) for (const x of opt.witnesses ?? []) x.reward(total() - scored);
      scored = total();
      waiting = false;
    };
    const learner: Actor = {
      act: (obs) => {
        settle();
        if (opt.obsStats) noteSeen(opt.obsStats, obs);
        waiting = true;
        return actor.act(obs);
      },
    };
    const moment = (people: readonly [Hopper, Hopper]): void => {
      const { xpos, xmat, force } = senses;
      const h = people[me];
      const [p, q] = [3 * sim.pelvis[me]!, 3 * sim.pelvis[1 - me]!];
      const now = length(xpos[p]! - xpos[q]!, xpos[p + 1]! - xpos[q + 1]!);
      // Metres closer to the opponent. A jump back to the places after a clinch does not count.
      if (Math.abs(now - far) < 0.2) parts.closer += w.closer * (far - now);
      far = now;
      parts.upright += w.upright * bell((1 - xmat[9 * sim.chest[me]! + 8]!) / 0.1) * CONTROL_DT;
      if (h.down) parts.slip -= w.slip * Math.max(0, h.slide - slid);
      slid = h.down ? h.slide : 0;
      let [jerk, effort] = [0, 0];
      const moves = last[me]!;
      for (let k = 0; k < DUEL_MOVES; k++) {
        jerk += (moves[k]! - before[k]!) ** 2;
        before[k] = moves[k]!;
      }
      const from = me * PERSON_JOINTS.length;
      for (let j = 0; j < PERSON_JOINTS.length; j++) effort += (force[from + j]! / TORQUE_LIMIT[j]!) ** 2;
      parts.jerk -= (w.jerk * jerk * CONTROL_DT) / DUEL_MOVES;
      parts.effort -= (w.effort * effort * CONTROL_DT) / PERSON_JOINTS.length;
    };
    const m = this.duels.match(me === 0 ? [learner, opponent] : [opponent, learner], seed, { limit: opt.matchTime, record: opt.record, moment });
    const won = m.winner === me;
    const draw = m.winner === null;
    if (!m.void) {
      if (draw) parts.draw -= w.draw;
      else parts.win += won ? w.win : -w.win;
    }
    settle();
    for (const x of opt.witnesses ?? []) x.end(senses.look(me, last[me]!, null, 0), m.void === null);
    return {
      seed,
      score: total(),
      parts,
      seconds: won ? 1 : draw ? 0.5 : 0,
      success: won,
      failed: m.void ?? m.losses[me],
      duration: m.seconds,
      physicsSteps: m.physicsSteps,
      maxOverlap: senses.around.overlap,
      pushes: [],
      match: { place: me, how: m.how, other: m.losses[1 - me] ?? null },
      facts: { place: me, void: m.void ? 1 : 0, bumps: m.bumps, separations: m.separations, hops: m.hops[me], bothOut: draw && m.losses[me] ? 1 : 0 },
      frames: m.frames,
    };
  }
}
