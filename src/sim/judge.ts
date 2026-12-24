// Decides, 250 times per simulated second, whether an attempt still counts.
// It only sees plain measurements, so every rule can be tested without physics.
import { TIMESTEP } from './chairModel.ts';

export interface Level {
  readonly id: 1 | 2 | 3;
  /** Seconds the front legs must stay up without a break. */
  readonly holdSeconds: number;
  /** Longest attempt, seconds: time to lift off plus the hold. */
  readonly timeLimit: number;
  readonly feetMustBeOff: boolean;
  /** How far the chair must be tipped back, on top of the front legs being up. */
  readonly minTiltDeg: number;
  readonly minTiltSin: number;
  /** Two gentle pushes while the chair is held, see PUSH. */
  readonly pushes: boolean;
}
export type LevelId = 1 | 2 | 3 | 4 | 5;
/** Something for every level. Every event has at least three. */
export type PerLevel<T> = Readonly<Record<1 | 2 | 3, T> & Partial<Record<4 | 5, T>>>;
export function levelAt<T>(levels: PerLevel<T>, id: LevelId): T {
  const found = levels[id];
  if (found === undefined) throw new Error(`this event has no level ${id}`);
  return found;
}
export const LEVELS: Record<1 | 2 | 3, Level> = {
  1: { id: 1, holdSeconds: 10, timeLimit: 14, feetMustBeOff: false, minTiltDeg: 12, minTiltSin: 0.20791169081775934, pushes: false },
  2: { id: 2, holdSeconds: 5, timeLimit: 9, feetMustBeOff: true, minTiltDeg: 0, minTiltSin: 0, pushes: false },
  3: { id: 3, holdSeconds: 10, timeLimit: 14, feetMustBeOff: true, minTiltDeg: 0, minTiltSin: 0, pushes: true },
};

export const RULES = {
  frontLegClearance: 0.03, // m
  footClearance: 0.02, // m
  maxTiltSin: 0.6427876096865393, // sin 40 degrees
  seatContactGrace: 0.1, // s without pelvis-seat contact before it counts as leaving the seat
  maxOverlap: 0.01, // m: deeper than this, bodies are passing through each other
  maxSpeed: 60, // rad/s or m/s: beyond this the numbers are not trustworthy
} as const;

/**
 * Level 3: a finger pokes the chest twice. The clock for a push is the hold itself, so nobody can hold the
 * chair for 10 seconds without getting both. If the hold breaks, the next one gets them again.
 */
export const PUSH = {
  windows: [[2, 4], [6, 8]], // seconds of holding
  force: [15, 30], // newtons, forwards or backwards
  seconds: 0.1,
} as const;

export type FailReason =
  | 'tipped-over'
  | 'left-seat'
  | 'body-on-floor'
  | 'hand-on-chair'
  | 'foot-hooked-chair'
  | 'passed-through'
  | 'numbers-broke';

export interface Measurement {
  tiltSin: number;
  frontLegHeight: number;
  lowestFoot: number;
  pelvisOnSeat: boolean;
  /** Contact points between the floor and any body part except the feet. */
  otherFloorContacts: number;
  forearmChairContacts: number;
  legChairContacts: number;
  overlap: number;
  topSpeed: number;
}

export class Judge {
  private readonly level: Level;
  private readonly needed: number;
  private offSeat = 0;
  private streak = 0;
  private bestStreak = 0;
  failed: FailReason | null = null;
  success = false;

  constructor(level: Level) {
    this.level = level;
    this.needed = Math.round(level.holdSeconds / TIMESTEP);
  }

  /** Longest unbroken hold so far, in seconds, never more than the goal. */
  get seconds(): number {
    return Math.min(this.bestStreak, this.needed) * TIMESTEP;
  }

  /** Physics steps of the hold that is going on right now. */
  get holding(): number {
    return this.streak;
  }

  /** Call once per physics step. Returns false when the attempt is over because it failed. */
  step(m: Measurement): boolean {
    if (this.failed) return false;
    this.offSeat = m.pelvisOnSeat ? 0 : this.offSeat + 1;
    // Comparisons are written so that NaN also fails.
    if (!(m.topSpeed <= RULES.maxSpeed)) this.failed = 'numbers-broke';
    else if (!(m.overlap <= RULES.maxOverlap)) this.failed = 'passed-through';
    else if (!(m.tiltSin <= RULES.maxTiltSin)) this.failed = 'tipped-over';
    else if (m.otherFloorContacts > 0) this.failed = 'body-on-floor';
    else if (m.forearmChairContacts > 0) this.failed = 'hand-on-chair';
    else if (m.legChairContacts > 0) this.failed = 'foot-hooked-chair';
    else if (this.offSeat * TIMESTEP > RULES.seatContactGrace) this.failed = 'left-seat';
    if (this.failed) return false;
    // One physics step below the line resets the clock: shaking cannot add up to a hold.
    const up =
      m.frontLegHeight >= RULES.frontLegClearance &&
      m.tiltSin >= this.level.minTiltSin &&
      (!this.level.feetMustBeOff || m.lowestFoot >= RULES.footClearance);
    this.streak = up ? this.streak + 1 : 0;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    if (this.streak >= this.needed) this.success = true;
    return true;
  }
}
