// The three-legged race: decides, 250 times per simulated second, whether an attempt still counts.
// It only sees plain measurements, so every rule can be tested without physics.
import { TIMESTEP } from './chairModel.ts';
import type { LevelId } from './judge.ts';

export interface RaceLevel {
  readonly id: LevelId;
  /** What has to be done: stand for so many seconds, take so many steps on the spot, or cross the line at so many metres. */
  readonly task: 'stand' | 'steps' | 'metres';
  readonly goal: number;
  readonly timeLimit: number;
  /** How fast they are asked to go, m/s. */
  readonly speed: number;
  /** Time for two steps, one with the free legs and one with the tied legs. 0: no steps. */
  readonly beat: number;
  /** Longest time that somebody may have both feet in the air. */
  readonly flight: number;
}
export const RACE_LEVELS: Record<LevelId, RaceLevel> = {
  1: { id: 1, task: 'stand', goal: 5, timeLimit: 6, speed: 0, beat: 0, flight: 0.1 },
  2: { id: 2, task: 'steps', goal: 10, timeLimit: 10, speed: 0, beat: 1, flight: 0.1 },
  3: { id: 3, task: 'metres', goal: 5, timeLimit: 15, speed: 0.6, beat: 1, flight: 0.1 },
  4: { id: 4, task: 'metres', goal: 10, timeLimit: 25, speed: 0.6, beat: 1, flight: 0.1 },
  5: { id: 5, task: 'metres', goal: 10, timeLimit: 15, speed: 0.95, beat: 0.8, flight: 0.25 },
};

export const RACE_RULES = {
  uprightCos: 0.8660254037844386, // cos 30 degrees: a trunk leaning further than this is falling
  standingHip: 0.65, // m: lower than this is sitting down, not standing
  /** Both do their own walking: nobody may be dragged along behind the other one. */
  maxAhead: 0.4, // m between the two hips
  /** Middle of the pair to the middle of the lane. A lane on a real track is 1.22 m wide. */
  halfLane: 0.61,
  /** On the spot means on the spot. */
  spot: 0.5, // m
  /** Shoes grip. A foot that carries weight may slide this far before it is lifted again. */
  maxSlide: 0.1, // m
  maxPull: 400, // N that the band can hold
  pullTime: 0.1, // s over which the pull is averaged: cloth gives way a little, a short jolt does not tear it
  /** A step on the spot: the sole at least this high for at least so long. */
  stepHeight: 0.04, // m
  stepTime: 0.1, // s
  /** Crossing the line only counts for those who are still on their feet this much later. Diving over it does not. */
  afterLine: 0.5, // s
  maxOverlap: 0.04, // m
  maxSpeed: 60, // rad/s or m/s
} as const;

export type RaceFail = 'fell-over' | 'limb-on-floor' | 'dragged' | 'left-lane' | 'hopped' | 'slid' | 'band-tore' | 'passed-through' | 'numbers-broke';

export interface RaceMeasurement {
  /** For A and B. x: how far along the track, y: to the left of the middle of the lane, hip: height. In metres. */
  x: [number, number];
  y: [number, number];
  hip: [number, number];
  /** 1 = upright trunk, 0 = level with the floor. */
  up: [number, number];
  /** The free foot and the tied foot of A, then of B. Height of the lowest point of the sole, and whether it touches the floor. */
  sole: [number, number, number, number];
  down: [boolean, boolean, boolean, boolean];
  /** How far every foot has slid since it touched the floor. */
  slide: [number, number, number, number];
  /** Contact points between the floor and anything except feet. */
  otherFloorContacts: number;
  /** Pull on the band at this moment, newtons. */
  pull: number;
  overlap: number;
  topSpeed: number;
}
const WHO = [0, 1] as const;

export class RaceJudge {
  private readonly level: RaceLevel;
  private readonly inAir = [0, 0];
  private readonly high = [0, 0]; // for how long both free feet, both tied feet have been up
  private lastStep: 0 | 1 | null = null;
  private crossed = 0;
  private steps = 0;
  private done = 0;
  private time = 0;
  /** The pull on the band, averaged over the last moments. */
  strain = 0;
  failed: RaceFail | null = null;
  success = false;

  constructor(level: RaceLevel) {
    this.level = level;
  }
  /** How much of the goal was reached: seconds, steps or metres. Never more than the goal. */
  get reached(): number {
    return Math.min(this.done, this.level.goal);
  }
  /** Steps that both took together, free legs and tied legs in turn. */
  get stepsTogether(): number {
    return this.steps;
  }

  /** Call once per physics step. Returns false when the attempt is over because it failed. */
  step(m: RaceMeasurement): boolean {
    if (this.failed) return false;
    const R = RACE_RULES;
    const { level } = this;
    this.strain += (m.pull - this.strain) * (TIMESTEP / R.pullTime);
    for (const w of WHO) this.inAir[w] = m.down[2 * w] || m.down[2 * w + 1] ? 0 : this.inAir[w]! + TIMESTEP;
    // Comparisons are written so that NaN also fails.
    if (!(m.topSpeed <= R.maxSpeed)) this.failed = 'numbers-broke';
    else if (!(m.overlap <= R.maxOverlap)) this.failed = 'passed-through';
    else if (!(this.strain <= R.maxPull)) this.failed = 'band-tore';
    else if (m.otherFloorContacts > 0) this.failed = 'limb-on-floor';
    else if (!(Math.min(...m.up) >= R.uprightCos) || !(Math.min(...m.hip) >= R.standingHip)) this.failed = 'fell-over';
    else if (!(Math.abs(m.x[0] - m.x[1]) <= R.maxAhead)) this.failed = 'dragged';
    else if (!(Math.abs(m.y[0] + m.y[1]) / 2 <= R.halfLane)) this.failed = 'left-lane';
    else if (level.speed === 0 && !(Math.abs(m.x[0] + m.x[1]) / 2 <= R.spot)) this.failed = 'left-lane';
    else if (Math.max(...(this.inAir as [number, number])) > level.flight) this.failed = 'hopped';
    else if (!(Math.max(...m.slide) <= R.maxSlide)) this.failed = 'slid';
    if (this.failed) return false;

    this.time += TIMESTEP;
    // A step together: both free feet are up while both tied feet stand, or the other way round. Always in turn.
    for (const leg of [0, 1] as const) {
      const [a, b] = [leg, 2 + leg];
      const [c, d] = [1 - leg, 3 - leg];
      const up = Math.min(m.sole[a]!, m.sole[b]!) >= R.stepHeight && m.down[c] && m.down[d];
      this.high[leg] = up ? this.high[leg]! + TIMESTEP : 0;
      if (this.high[leg]! >= R.stepTime && this.lastStep !== leg) {
        this.lastStep = leg;
        this.steps++;
      }
    }
    if (level.task === 'stand') this.done = this.time;
    else if (level.task === 'steps') this.done = this.steps;
    else this.done = Math.max(this.done, Math.min(...m.x)); // the one behind counts
    this.crossed = this.done >= level.goal - 1e-9 ? this.crossed + TIMESTEP : 0;
    if (this.crossed >= (level.task === 'metres' ? R.afterLine : TIMESTEP / 2)) this.success = true;
    return true;
  }
}
