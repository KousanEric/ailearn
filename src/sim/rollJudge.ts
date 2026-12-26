// Log rolling: decides, 250 times per simulated second, who is still in the game.
// It only sees plain measurements, so every rule can be tested without physics.
import { MATCH_TIME } from './attempt.ts';
import { TIMESTEP } from './chairModel.ts';
import type { LevelId } from './judge.ts';

export const ROLL_RULES = {
  /** Both feet may leave the log for this long, for a jump. Nobody comes back after more than that. */
  maxAir: 0.6, // s
  /** Slower than this for longer than that: nobody is doing anything, and the match is a draw. */
  still: 0.5, // rad/s
  maxStill: 5, // s
  /** Both lose within this time: a draw. */
  sameTime: 0.1, // s
  /** Only for matches from before D-111, which are played again as they were. All newer ones last up to MATCH_TIME. */
  matchTime: 30, // s
  /** A foot this deep in the wood, below the carpet: the simulation has gone wrong. */
  maxDepth: 0.005, // m
  maxSpeed: 80, // rad/s or m/s
} as const;

/** What the judge has to know about one person. */
export interface Roller {
  /** Does the inner foot touch the log, and the outer one? */
  down: [boolean, boolean];
  /** How far the foot that is closest to the middle line still is from it, metres. Below 0: it has crossed it. */
  toMiddle: number;
  /** Contact points between the log and anything except the feet, and between the mat and anything at all. */
  bodyOnLog: number;
  onMat: number;
  /** This person has reached over the middle line and touches the opponent there. */
  reachesOver: boolean;
}
/** What concerns the whole world. */
export interface LogState {
  speed: number; // of the log, rad/s
  /** How deep a foot is in the wood, below the carpet. */
  depth: number;
  topSpeed: number;
}
export type RollLoss = 'on-mat' | 'body-on-log' | 'crossed-middle' | 'touched-opponent' | 'off-log';
export type RollBroken = 'sank-in' | 'numbers-broke';
export const roller = (): Roller => ({ down: [true, true], toMiddle: 0.7, bodyOnLog: 0, onMat: 0, reachesOver: false });

/** Keeps an eye on one person. The rules are the same when practising alone and in a duel. */
export class RollWatch {
  private air = 0;
  /** How often a foot was put back on the log. */
  steps = 0;
  private readonly was = [true, true];
  lost: RollLoss | null = null;

  step(p: Roller): void {
    if (this.lost) return;
    p.down.forEach((d, i) => {
      if (d && !this.was[i]) this.steps++;
      this.was[i] = d;
    });
    this.air = p.down[0] || p.down[1] ? 0 : this.air + TIMESTEP;
    if (p.onMat > 0) this.lost = 'on-mat';
    else if (p.bodyOnLog > 0) this.lost = 'body-on-log';
    else if (p.reachesOver) this.lost = 'touched-opponent';
    // Written so that NaN also counts.
    else if (!(p.toMiddle >= 0)) this.lost = 'crossed-middle';
    else if (this.air > ROLL_RULES.maxAir + 1e-9) this.lost = 'off-log';
  }
}
const broken = (s: LogState): RollBroken | null => (!(s.topSpeed <= ROLL_RULES.maxSpeed) ? 'numbers-broke' : !(s.depth <= ROLL_RULES.maxDepth) ? 'sank-in' : null);

/** The basics, one person alone. */
export interface RollLevel {
  readonly id: LevelId;
  /** The log is locked, is hard to turn, turns freely, or is driven by a motor. `either`: free in every second attempt, motor in the others. */
  readonly log: 'locked' | 'heavy' | 'free' | 'motor' | 'either';
  readonly goal: number; // s
  readonly timeLimit: number;
  /** Only the time counts in which the log turns at least at the speed that a match demands. */
  readonly tread: boolean;
}
/**
 * Level 5 has nothing new. While they practised with the motor, some forgot how to stand on a log without one, and
 * matches have no motor (D-115). So the last exam before the matches asks for both.
 */
export const ROLL_LEVELS: Record<LevelId, RollLevel> = {
  1: { id: 1, log: 'locked', goal: 10, timeLimit: 11, tread: false },
  2: { id: 2, log: 'heavy', goal: 10, timeLimit: 14, tread: true },
  3: { id: 3, log: 'free', goal: 10, timeLimit: 11, tread: false },
  4: { id: 4, log: 'motor', goal: 10, timeLimit: 11, tread: false },
  5: { id: 5, log: 'either', goal: 10, timeLimit: 11, tread: false },
};
export const ROLL_PRACTICE = {
  heavyDrag: 25, // N·m·s/rad
  /** Level 4: the motor goes from one speed to the next, forwards and backwards in turn. */
  motorSpeed: 8, // rad/s, the fastest
  slowest: 0.5, // of the fastest, at every turning point
  between: [1.5, 3], // s, from one turning point to the next
} as const;

export type RollFail = RollLoss | RollBroken;
export class RollJudge {
  readonly watch = new RollWatch();
  private readonly level: RollLevel;
  private time = 0;
  private treading = 0;
  failed: RollFail | null = null;

  constructor(level: RollLevel) {
    this.level = level;
  }
  /** Seconds, never more than the goal. */
  get reached(): number {
    return Math.min(this.level.goal, this.level.tread ? this.treading : this.time);
  }
  get success(): boolean {
    return this.reached >= this.level.goal - 1e-9;
  }
  /** Call once per physics step. Returns false when the attempt is over. */
  step(p: Roller, s: LogState): boolean {
    if (this.failed) return false;
    this.watch.step(p);
    this.failed = broken(s) ?? this.watch.lost;
    if (this.failed) return false;
    this.time += TIMESTEP;
    if (Math.abs(s.speed) >= ROLL_RULES.still) this.treading += TIMESTEP;
    return true;
  }
}

/** A duel. `winner`: 0 = A, 1 = B, null = a draw. `void`: the simulation went wrong, the match does not count. */
export interface RollVerdict {
  winner: 0 | 1 | null;
  void: RollBroken | null;
  losses: [RollLoss | null, RollLoss | null];
  /** Nobody turned the log. */
  still: boolean;
  seconds: number;
}
export class RollDuelJudge {
  readonly watch: readonly [RollWatch, RollWatch] = [new RollWatch(), new RollWatch()];
  private time = 0;
  private lostAt = Infinity;
  private slow = 0;
  private way = 0;
  /** How often the log has changed its direction. */
  turns = 0;
  verdict: RollVerdict | null = null;
  private readonly limit: number;

  /** `limit`: a draw after so many seconds. */
  constructor(limit: number = MATCH_TIME) {
    this.limit = limit;
  }

  /** Call once per physics step. Returns false when the match is over: read the verdict. */
  step(p: readonly [Roller, Roller], s: LogState): boolean {
    if (this.verdict) return false;
    const R = ROLL_RULES;
    this.time += TIMESTEP;
    const end = (winner: 0 | 1 | null, wrong: RollBroken | null = null, still = false): false => {
      this.verdict = { winner, void: wrong, losses: [this.watch[0].lost, this.watch[1].lost], still, seconds: this.time };
      return false;
    };
    const wrong = broken(s);
    if (wrong) return end(null, wrong);
    this.watch.forEach((w, i) => w.step(p[i as 0 | 1]));
    const [a, b] = this.watch;
    if (a.lost && b.lost) return end(null);
    if (a.lost || b.lost) {
      if (this.lostAt === Infinity) this.lostAt = this.time;
      return this.time - this.lostAt >= R.sameTime - 1e-9 ? end(a.lost ? 1 : 0) : true;
    }
    const fast = Math.abs(s.speed) >= R.still;
    this.slow = fast ? 0 : this.slow + TIMESTEP;
    if (fast) {
      if (this.way !== 0 && Math.sign(s.speed) !== this.way) this.turns++;
      this.way = Math.sign(s.speed);
    }
    if (this.slow > R.maxStill + 1e-9) return end(null, null, true);
    return this.time >= this.limit - 1e-9 ? end(null) : true;
  }
}
