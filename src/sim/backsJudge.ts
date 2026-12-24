// "Back to back": decides, 250 times per simulated second, whether an attempt still counts.
// It only sees plain measurements, so every rule can be tested without physics.
import { TIMESTEP } from './chairModel.ts';
import type { LevelId } from './judge.ts';

export interface BacksLevel {
  readonly id: LevelId;
  readonly holdSeconds: number;
  readonly timeLimit: number;
  /** Level 1: both bottoms at least 15 cm off the floor. Levels 2 and 3: both standing. */
  readonly standing: boolean;
  /** One weighs 54 kg, the other one 66 kg. */
  readonly unequal: boolean;
}
export const BACKS_LEVELS: Record<1 | 2 | 3, BacksLevel> = {
  1: { id: 1, holdSeconds: 1, timeLimit: 6, standing: false, unequal: false },
  2: { id: 2, holdSeconds: 3, timeLimit: 10, standing: true, unequal: false },
  3: { id: 3, holdSeconds: 3, timeLimit: 10, standing: true, unequal: true },
};

export const BACKS_RULES = {
  offFloor: 0.15, // m, lowest point of the bottom
  standingHip: 0.77, // m
  uprightCos: 0.9396926207859084, // cos 20 degrees
  fallenCos: 0.5, // cos 60 degrees: a trunk leaning further than this is falling
  /** The backs must stay together until both hips are this high. Alone, nobody can get up like this. */
  togetherUntil: 0.55, // m
  apartGrace: 0.5, // s
  /** Nobody may stand up first and then pull the other one up. */
  maxAhead: 0.25, // m between the two hips
  maxPull: 250, // N that two linked elbows can hold
  pullTime: 0.1, // s over which the pull is averaged: arms give way a little, a short jolt does not open them
  maxOverlap: 0.04, // m: a hard stamp presses a foot 2 cm into the soft floor, more than 4 would be passing through
  maxSpeed: 60, // rad/s or m/s
} as const;

export type BacksFail = 'fell-over' | 'limb-on-floor' | 'let-go' | 'backs-apart' | 'one-ahead' | 'passed-through' | 'numbers-broke';

export interface BacksMeasurement {
  /** Height of the hip joints, and of the lowest point of the bottom: A, B. */
  hip: [number, number];
  bottom: [number, number];
  /** 1 = upright trunk, 0 = level with the floor. */
  up: [number, number];
  /** Contact points between the floor and anything except feet and bottom. */
  otherFloorContacts: number;
  backsTouch: boolean;
  /** Pull on the two links at this moment, newtons. */
  pull: [number, number];
  overlap: number;
  topSpeed: number;
}

export class BacksJudge {
  private readonly level: BacksLevel;
  private readonly needed: number;
  private apart = 0;
  private streak = 0;
  private bestStreak = 0;
  private gotUp = false;
  private readonly pull = [0, 0];
  failed: BacksFail | null = null;
  success = false;

  constructor(level: BacksLevel) {
    this.level = level;
    this.needed = Math.round(level.holdSeconds / TIMESTEP);
  }
  /** Longest unbroken hold so far, in seconds, never more than the goal. */
  get seconds(): number {
    return Math.min(this.bestStreak, this.needed) * TIMESTEP;
  }

  /** The stronger pull on one of the links, averaged over the last moments. */
  get strain(): number {
    return Math.max(...(this.pull as [number, number]));
  }

  /** Call once per physics step. Returns false when the attempt is over because it failed. */
  step(m: BacksMeasurement): boolean {
    if (this.failed) return false;
    const R = BACKS_RULES;
    this.gotUp ||= Math.min(...m.hip) >= R.togetherUntil;
    this.apart = m.backsTouch ? 0 : this.apart + 1;
    m.pull.forEach((p, i) => (this.pull[i]! += (p - this.pull[i]!) * (TIMESTEP / R.pullTime)));
    // Comparisons are written so that NaN also fails.
    if (!(m.topSpeed <= R.maxSpeed)) this.failed = 'numbers-broke';
    else if (!(m.overlap <= R.maxOverlap)) this.failed = 'passed-through';
    else if (!(this.strain <= R.maxPull)) this.failed = 'let-go';
    else if (m.otherFloorContacts > 0) this.failed = 'limb-on-floor';
    else if (!(Math.min(...m.up) >= R.fallenCos)) this.failed = 'fell-over';
    else if (!(Math.abs(m.hip[0] - m.hip[1]) <= R.maxAhead)) this.failed = 'one-ahead';
    else if (!this.gotUp && this.apart * TIMESTEP > R.apartGrace) this.failed = 'backs-apart';
    if (this.failed) return false;
    const there = this.level.standing ? Math.min(...m.hip) >= R.standingHip && Math.min(...m.up) >= R.uprightCos : Math.min(...m.bottom) >= R.offFloor;
    this.streak = there ? this.streak + 1 : 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    if (this.streak >= this.needed) this.success = true;
    return true;
  }
}
