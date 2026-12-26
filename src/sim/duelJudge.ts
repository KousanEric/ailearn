// The hopping duel: decides, 250 times per simulated second, who is still in the game.
// It only sees plain measurements, so every rule can be tested without physics.
import { MATCH_TIME } from './attempt.ts';
import { TIMESTEP } from './chairModel.ts';
import { RING } from './duelModel.ts';
import type { LevelId } from './judge.ts';

export const DUEL_RULES = {
  /** What one hand can hold on to, newtons, averaged over a moment: fingers give way a little. */
  maxGrip: 250,
  gripTime: 0.1, // s
  /** A hop: the sole is in the air for so long and gets so high. */
  hopTime: 0.1, // s
  hopHeight: 0.02, // m
  /** Whoever stays on the floor for longer than this has stopped hopping. */
  hopPause: 0.8, // s
  /** Hopping, not shuffling: the sole may slide so far before it is lifted again, except just after a bump. */
  maxSlide: 0.1, // m
  afterBump: 1, // s
  /** No bumping with the head: if a head touches the opponent while it is moving there faster than this, its owner loses. */
  headSpeed: 0.5, // m/s
  /** Both lose within this time: a draw. */
  sameTime: 0.1, // s
  /** Only for matches from before D-111, which are played again as they were. All newer ones last up to MATCH_TIME. */
  matchTime: 20, // s
  /** Leaning on each other for longer than this: the referee separates them, and they begin again. Short gaps count as leaning. */
  maxClinch: 2, // s
  clinchGap: 0.25, // s
  maxOverlap: 0.05, // m
  maxSpeed: 80, // rad/s or m/s
} as const;

/** What the judge has to know about one person. */
export interface Hopper {
  /** Does the sole touch the floor, how high is its lowest point, and how far has it slid since it landed? */
  down: boolean;
  sole: number;
  slide: number;
  /** The middle of the sole: where it is, and how far the nearest point of the sole is from the middle of the ring. */
  foot: [number, number];
  nearest: number;
  heldFootDown: boolean;
  /** Contact points between the floor and anything except the two feet. */
  otherFloorContacts: number;
  /** Pull on the two hands at this moment, newtons. */
  grip: [number, number];
  /** Speed of the head towards the opponent while it touches the opponent, 0 otherwise. */
  headHit: number;
}
/** What concerns the whole world. */
export interface Surroundings {
  overlap: number;
  topSpeed: number;
  /** Do the two touch each other? */
  touching: boolean;
}
export type Loss = 'held-foot-down' | 'fell' | 'lost-grip' | 'left-ring' | 'slid' | 'head';
export type Broken = 'passed-through' | 'numbers-broke';

export const hopper = (): Hopper => ({ down: true, sole: 0, slide: 0, foot: [0, 0], nearest: 0, heldFootDown: false, otherFloorContacts: 0, grip: [0, 0], headHit: 0 });

/** Keeps an eye on one person. The rules are the same when practising alone and in a duel. */
export class Watch {
  private readonly pull = [0, 0];
  private air = 0;
  private top = 0;
  private floor = 0;
  private since = Infinity; // the latest bump
  /** Hops in a row without stopping, and for how long that has been going on. */
  hops = 0;
  hopping = 0;
  allHops = 0;
  /** The longest row of hops without stopping. */
  mostHops = 0;
  lost: Loss | null = null;

  /** The stronger pull on one of the hands, averaged over the last moments. */
  get strain(): number {
    return Math.max(...(this.pull as [number, number]));
  }

  step(h: Hopper, touching = false): void {
    if (this.lost) return;
    const R = DUEL_RULES;
    h.grip.forEach((p, i) => (this.pull[i]! += (p - this.pull[i]!) * (TIMESTEP / R.gripTime)));
    this.since = touching ? 0 : this.since + TIMESTEP;
    if (h.down) {
      if (this.air >= R.hopTime - 1e-9 && this.top >= R.hopHeight) {
        this.mostHops = Math.max(this.mostHops, ++this.hops);
        this.allHops++;
        this.floor = 0;
      }
      this.air = this.top = 0;
      this.floor += TIMESTEP;
      if (this.floor > R.hopPause) this.hops = this.hopping = 0;
    } else {
      this.air += TIMESTEP;
      this.top = Math.max(this.top, h.sole);
    }
    if (this.hops > 0) this.hopping += TIMESTEP;
    // Comparisons are written so that NaN also counts.
    if (h.heldFootDown) this.lost = 'held-foot-down';
    else if (h.otherFloorContacts > 0) this.lost = 'fell';
    else if (!(this.strain <= R.maxGrip)) this.lost = 'lost-grip';
    else if (h.down && !(h.nearest <= RING.radius)) this.lost = 'left-ring';
    else if (!(h.slide <= R.maxSlide) && this.since > R.afterBump) this.lost = 'slid';
    else if (h.headHit > R.headSpeed) this.lost = 'head';
  }
}

const broken = (s: Surroundings): Broken | null => (!(s.topSpeed <= DUEL_RULES.maxSpeed) ? 'numbers-broke' : !(s.overlap <= DUEL_RULES.maxOverlap) ? 'passed-through' : null);

/** The basics, one person alone. */
export interface HopLevel {
  readonly id: LevelId;
  readonly task: 'stand' | 'hop' | 'marks';
  /** Seconds, or marks on the floor. */
  readonly goal: number;
  readonly timeLimit: number;
  readonly push: boolean;
}
export const HOP_LEVELS: Record<1 | 2 | 3 | 4, HopLevel> = {
  1: { id: 1, task: 'stand', goal: 5, timeLimit: 6, push: false },
  2: { id: 2, task: 'hop', goal: 10, timeLimit: 12, push: false },
  3: { id: 3, task: 'marks', goal: 3, timeLimit: 10, push: false },
  4: { id: 4, task: 'marks', goal: 3, timeLimit: 10, push: true },
};
export const HOP_RULES = {
  /** On the spot means on the spot. */
  spot: 0.5, // m
  /** A mark counts when the middle of the sole lands this close to it. */
  markSize: 0.25, // m
  /** From one mark to the next. */
  markStep: [0.9, 1.1], // m
  /** Marks are at least this far inside the chalk. */
  markMargin: 0.35, // m
  /** Level 4: one push on the chest from any side, at some moment between these. Then stay on your foot for so long. */
  pushAt: [1, 6], // s
  pushForce: [80, 140], // N
  pushTime: 0.2, // s
  afterPush: 1, // s
} as const;

export type HopFail = Loss | Broken | 'left-spot';

export class HopJudge {
  readonly watch = new Watch();
  private readonly level: HopLevel;
  private readonly start: readonly [number, number];
  private readonly places: readonly (readonly [number, number])[];
  private time = 0;
  private best = 0;
  marks = 0;
  failed: HopFail | null = null;
  success = false;

  /** `start`: where the foot stands at the beginning. `marks`: the places to go to, in order. */
  constructor(level: HopLevel, start: readonly [number, number], places: readonly (readonly [number, number])[] = []) {
    this.level = level;
    this.places = places;
    this.start = start;
  }
  /** How much of the goal was reached: seconds or marks. Never more than the goal. */
  get reached(): number {
    return Math.min(this.best, this.level.goal);
  }
  /** The mark to go to now. */
  get next(): readonly [number, number] {
    return this.places[Math.min(this.marks, this.places.length - 1)] ?? this.start;
  }

  /** Call once per physics step. `pushOver`: seconds since the push has ended. Returns false when the attempt is over. */
  step(h: Hopper, s: Surroundings, pushOver = Infinity): boolean {
    if (this.failed) return false;
    const { level, watch } = this;
    const H = HOP_RULES;
    watch.step(h);
    this.failed = broken(s) ?? watch.lost;
    const away = (at: readonly [number, number]): number => Math.sqrt((h.foot[0] - at[0]) ** 2 + (h.foot[1] - at[1]) ** 2);
    if (!this.failed && level.task !== 'marks' && !(away(this.start) <= H.spot)) this.failed = 'left-spot';
    if (this.failed) return false;
    this.time += TIMESTEP;
    if (level.task === 'marks') {
      if (h.down && this.marks < level.goal && away(this.next) <= H.markSize) this.marks++;
      this.best = this.marks;
    } else this.best = Math.max(this.best, level.task === 'stand' ? this.time : watch.hopping);
    if (this.best >= level.goal - 1e-9 && (!level.push || pushOver >= H.afterPush)) this.success = true;
    return true;
  }
}

/** A duel. `winner`: 0 = A, 1 = B, null = a draw. `void`: the simulation went wrong, the match does not count. */
export interface Verdict {
  winner: 0 | 1 | null;
  void: Broken | null;
  losses: [Loss | null, Loss | null];
  seconds: number;
}
export class DuelJudge {
  readonly watch: readonly [Watch, Watch] = [new Watch(), new Watch()];
  private time = 0;
  private lostAt = Infinity;
  private touch = 0;
  private gap = Infinity;
  /** Separate touches, and how often the referee had to separate the two. */
  bumps = 0;
  separations = 0;
  verdict: Verdict | null = null;
  private readonly limit: number;

  /** `limit`: a draw after so many seconds. */
  constructor(limit: number = MATCH_TIME) {
    this.limit = limit;
  }

  /** Call once per physics step. 'separate' means: put both back to their places. 'over' means: read the verdict. */
  step(h: readonly [Hopper, Hopper], s: Surroundings): 'go-on' | 'separate' | 'over' {
    if (this.verdict) return 'over';
    const R = DUEL_RULES;
    this.time += TIMESTEP;
    const end = (winner: 0 | 1 | null, wrong: Broken | null = null): 'over' => {
      this.verdict = { winner, void: wrong, losses: [this.watch[0].lost, this.watch[1].lost], seconds: this.time };
      return 'over';
    };
    const wrong = broken(s);
    if (wrong) return end(null, wrong);
    if (s.touching) {
      if (this.gap > R.clinchGap) {
        this.bumps++;
        this.touch = 0;
      }
      this.gap = 0;
    } else this.gap += TIMESTEP;
    if (this.gap <= R.clinchGap) this.touch += TIMESTEP;
    this.watch.forEach((w, i) => w.step(h[i as 0 | 1], s.touching));
    const [a, b] = this.watch;
    // The first one out has lost, unless the other one follows at once.
    if (a.lost && b.lost) return end(null);
    if (a.lost || b.lost) {
      if (this.lostAt === Infinity) this.lostAt = this.time;
      return this.time - this.lostAt >= R.sameTime - 1e-9 ? end(a.lost ? 1 : 0) : 'go-on';
    }
    if (this.time >= this.limit - 1e-9) return end(null);
    if (this.touch > R.maxClinch) {
      this.touch = 0;
      this.gap = Infinity;
      this.separations++;
      return 'separate';
    }
    return 'go-on';
  }
}
