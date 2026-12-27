// Toss and catch: decides, 250 times per simulated second, whether an attempt still counts and how far it has got.
// It only sees plain measurements, so every rule can be tested without physics.
import { TIMESTEP } from './chairModel.ts';
import type { LevelId } from './judge.ts';

export const TOSS_RULES = {
  /** Longest attempt, from the spec. */
  timeLimit: 6, // s
  // Holding the dummy after the catch. All of this at the same time, without a break.
  minHeight: 0.7, // m, centre of mass of the dummy: nobody may "catch" it by squatting until it nearly lies on the floor
  maxSpeed: 0.3, // m/s
  /** The trunk of the dummy leans by 15 to 60 degrees against the floor, head up. These are the sines. */
  leanMin: 0.25881904510252074,
  leanMax: 0.8660254037844386,
  /** Arms count as holding from this force on, and the arms of at least two people have to. */
  armForce: 10, // N
  holders: 2,
  /** Arms carry at least this share of what holds the dummy up. Otherwise it lies on heads and shoulders. */
  armShare: 0.7,
  /**
   * These forces are averages over so long, like on a scale. In the simulation a contact can vanish for a single step of
   * 4 ms while the dummy trembles, and every time the two seconds would begin again (D-102).
   */
  forceTime: 0.05, // s
  // Tossing.
  /** The dummy has to lie on somebody for so long before a toss counts, or it might only be bouncing. */
  lieFirst: 0.2, // s
  /** Level 3: so far from straight up may it come down again. */
  maxDrift: 0.3, // m
  // Faults.
  /** The strongest push on the dummy, in multiples of its weight. A starting value from the spec. */
  maxLoad: 8,
  /** Deeper than this inside each other, not counting the padding: the simulation has gone wrong. */
  maxDepth: 0.01, // m
  topSpeed: 80, // rad/s or m/s
} as const;

export interface TossMeasurement {
  /** The dummy: centre of mass, how fast it moves, the sine of the lean of its trunk, and whether its face is up. */
  at: [x: number, y: number, z: number];
  speed: number;
  lean: number;
  faceUp: boolean;
  /** Force on the arms of every person, N, and what all people together push upwards, with and without arms. */
  arms: [number, number, number];
  armsUp: number;
  peopleUp: number;
  /** Contact points with any person, and with the floor. */
  touched: number;
  onFloor: number;
  /** Force on the dummy, in multiples of its weight. */
  load: number;
  /** Its head touches somebody's head. */
  heads: boolean;
  /** Contact points between the floor and anything but the feet of a person. */
  peopleOnFloor: number;
  depth: number;
  topSpeed: number;
}
export const quiet = (): TossMeasurement => ({
  at: [0, 0, 1.2], speed: 0, lean: 0.5, faceUp: true, arms: [0, 0, 0], armsUp: 0, peopleUp: 0, touched: 0, onFloor: 0, load: 0, heads: false, peopleOnFloor: 0, depth: 0, topSpeed: 0,
});

export type TossFail = 'dummy-on-floor' | 'catcher-fell' | 'heads-hit' | 'too-hard' | 'crooked' | 'passed-through' | 'numbers-broke';

export interface TossLevel {
  readonly id: LevelId;
  /** Weight of the dummy, and how far above the arms it is let go. */
  readonly kilograms: number;
  readonly drop: number; // m
  /** It has to be tossed at least so high first (0: only caught). */
  readonly toss: number; // m
  /** Seconds of holding it after the catch (0: only the toss counts). */
  readonly hold: number;
}
/**
 * First catching, then tossing, then both, then the same with a heavier dummy. In level 2 it falls as fast as after a
 * toss. Tossing begins with the dummy put onto the arms from 5 cm above them. Why not 45 kg: D-084.
 */
export const TOSS_LEVELS: Record<LevelId, TossLevel> = {
  1: { id: 1, kilograms: 20, drop: 0.3, toss: 0, hold: 2 },
  2: { id: 2, kilograms: 20, drop: 0.8, toss: 0, hold: 2 },
  3: { id: 3, kilograms: 20, drop: 0.05, toss: 0.5, hold: 0 },
  4: { id: 4, kilograms: 20, drop: 0.05, toss: 0.5, hold: 2 },
  5: { id: 5, kilograms: 30, drop: 0.05, toss: 0.5, hold: 2 },
};

/** The forces that hold the dummy, averaged over the last `forceTime` seconds. */
class Scale {
  private readonly rows = Array.from({ length: Math.round(TOSS_RULES.forceTime / TIMESTEP) }, () => new Float64Array(5));
  private next = 0;
  read(m: TossMeasurement): TossMeasurement {
    const { rows } = this;
    rows[this.next]!.set([...m.arms, m.armsUp, m.peopleUp]);
    this.next = (this.next + 1) % rows.length;
    const mean = (k: number): number => rows.reduce((sum, row) => sum + row[k]!, 0) / rows.length;
    return { ...m, arms: [mean(0), mean(1), mean(2)], armsUp: mean(3), peopleUp: mean(4) };
  }
}

/** Does it lie quietly in their arms, as the rules of the catch demand? */
export function held(m: TossMeasurement): boolean {
  const R = TOSS_RULES;
  return (
    m.onFloor === 0 &&
    m.faceUp &&
    m.lean >= R.leanMin &&
    m.lean <= R.leanMax &&
    m.at[2] >= R.minHeight &&
    m.speed < R.maxSpeed &&
    m.arms.filter((f) => f >= R.armForce).length >= R.holders &&
    m.armsUp >= R.armShare * m.peopleUp
  );
}

export class TossJudge {
  private readonly level: TossLevel;
  private readonly scale = new Scale();
  private time = 0;
  private lying = 0;
  private holding = 0;
  /** Where the centre of mass was when the last hand let go. Null: somebody is touching it. */
  private from: [number, number, number] | null = null;
  private rise = 0;
  private air = 0;
  /** The longest time without any contact after a toss, the highest toss, and the strongest push so far. */
  airtime = 0;
  height = 0;
  hardest = 0;
  bestHold = 0;
  /** Only where the toss is the end: how far aside a toss that was high enough came down, in metres. Null: not yet. */
  drift: number | null = null;
  /** The toss was high enough. From here on only the catch is left. */
  tossed = false;
  failed: TossFail | null = null;

  constructor(level: TossLevel) {
    this.level = level;
    this.tossed = level.toss === 0;
  }
  get goal(): number {
    return this.level.hold || this.level.toss;
  }
  /** Seconds of holding, or metres of height where only the toss counts. Never more than the goal. */
  get reached(): number {
    if (this.level.hold) return Math.min(this.level.hold, this.bestHold);
    return this.tossed ? this.level.toss : Math.min(this.level.toss, this.height);
  }
  get success(): boolean {
    return this.level.hold ? this.bestHold >= this.level.hold - 1e-9 : this.tossed;
  }
  /**
   * 1: came down exactly where it was let go. 0.5: just near enough to count. Further away it is less and less, but never
   * nothing, so that even a very crooked toss can be told from a worse one. 0: not down yet.
   */
  get landing(): number {
    return this.drift === null ? 0 : 1 / (1 + (this.drift / TOSS_RULES.maxDrift) ** 2);
  }
  /** Seconds without a break in which the dummy has now been held as it should be. */
  get hold(): number {
    return this.holding;
  }

  /** Call once per physics step. Returns false when the attempt is over. */
  step(m: TossMeasurement): boolean {
    if (this.failed) return false;
    const R = TOSS_RULES;
    this.time += TIMESTEP;
    this.hardest = Math.max(this.hardest, m.load);
    // Written so that NaN also counts.
    if (!(m.topSpeed <= R.topSpeed)) this.failed = 'numbers-broke';
    else if (!(m.depth <= R.maxDepth)) this.failed = 'passed-through';
    else if (m.peopleOnFloor > 0) this.failed = 'catcher-fell';
    else if (m.heads) this.failed = 'heads-hit';
    else if (m.load > R.maxLoad) this.failed = 'too-hard';
    else this.fly(m);
    // The toss of level 3 has succeeded before the dummy reaches the floor. In all other levels the floor is the end.
    if (!this.failed && m.onFloor > 0) this.failed = 'dummy-on-floor';
    if (this.failed) return false;
    this.holding = held(this.scale.read(m)) && this.tossed ? this.holding + TIMESTEP : 0;
    this.bestHold = Math.max(this.bestHold, this.holding);
    if (this.level.hold === 0 && this.tossed) return false;
    return this.time < R.timeLimit - 1e-9;
  }

  /** Follows the dummy through the air. The height counts from the moment in which the last contact ended. */
  private fly(m: TossMeasurement): void {
    if (m.touched > 0 || m.onFloor > 0) {
      this.lying += TIMESTEP;
      this.from = null;
      return;
    }
    if (this.lying < TOSS_RULES.lieFirst) return; // it is still falling onto their arms for the first time
    if (!this.from) {
      this.from = [...m.at];
      this.rise = this.air = 0;
    }
    this.air += TIMESTEP;
    this.airtime = Math.max(this.airtime, this.air);
    this.rise = Math.max(this.rise, m.at[2] - this.from[2]);
    this.height = Math.max(this.height, this.rise);
    if (this.tossed || this.rise < this.level.toss) return;
    if (this.level.hold) this.tossed = true;
    else if (m.at[2] <= this.from[2]) {
      // Down again at the height of the hands: is it still where they can reach it?
      this.drift = Math.sqrt((m.at[0] - this.from[0]) ** 2 + (m.at[1] - this.from[1]) ** 2);
      if (this.drift <= TOSS_RULES.maxDrift) this.tossed = true;
      else this.failed = 'crooked';
    }
  }
}
