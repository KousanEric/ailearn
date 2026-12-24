// The faster a joint already turns, the less a muscle can still push it along. Without this rule a figure with
// quite normal strength could jump a metre high, because its legs would keep their full strength at any speed.
//
// Measured on 18 to 25 year olds: D. E. Anderson, M. L. Madigan, M. A. Nussbaum, "Maximum voluntary joint torque as a
// function of joint angle and angular velocity", Journal of Biomechanics 40 (2007) 3105-3113, equation 7 and table 3.
import type { MjData, MjModel } from '@mujoco/mujoco';
import type { PersonJoint } from './pairBody.ts';

/** Joint speeds (rad/s) at which 75% and 50% of the strength is left: the average of the men and the women in table 3. */
type Curve = readonly [threeQuarters: number, half: number];
const HIP_BACK: Curve = [1.573, 3.177];
const HIP_UP: Curve = [2.116, 4.308];
const KNEE_STRAIGHT: Curve = [1.455, 3.788];
const KNEE_BENT: Curve = [1.853, 4.823];
const TOES_DOWN: Curve = [0.925, 3.334];
const TOES_UP: Curve = [0.782, 2.17];
/**
 * Towards smaller and towards larger angles. The study measured hips, knees and ankles. For the other joints this is
 * an assumption: the trunk and the sideways movements of the hips are like the hips, the arms are like the knees.
 */
const CURVES: readonly (readonly [begin: string, smaller: Curve, larger: Curve])[] = [
  ['knee', KNEE_STRAIGHT, KNEE_BENT],
  ['ankle_roll', TOES_UP, TOES_UP],
  ['ankle', TOES_DOWN, TOES_UP],
  ['shoulder', KNEE_BENT, KNEE_BENT],
  ['elbow', KNEE_BENT, KNEE_BENT],
  ['', HIP_BACK, HIP_UP], // hips and waist
];

/** What share of the strength is left at this speed. Holding and braking are as strong as ever. */
export function strengthLeft(speed: number, [a, b]: Curve): number {
  if (speed <= 0) return 1;
  return Math.max(0, (2 * a * b + speed * (b - 3 * a)) / (2 * a * b + speed * (2 * b - 4 * a)));
}

/** Part of the rulebook of an event: whoever has learned with other muscles has learned in another world. */
export const MUSCLE_RULE = JSON.stringify(CURVES);

/** The muscles of one or more people with the same joints, in actuator order. */
export class Muscles {
  /** Full strength at any speed, like all figures before 2026-12-24. Only for comparing. */
  tireless = false;
  private readonly model: MjModel;
  private readonly data: MjData;
  private readonly speedAt: readonly number[];
  private readonly each: readonly { smaller: Curve; larger: Curve; neg: number; pos: number }[];

  constructor(model: MjModel, data: MjData, joints: readonly PersonJoint[], speedAt: readonly number[]) {
    this.model = model;
    this.data = data;
    this.speedAt = speedAt;
    this.each = speedAt.map((_, i) => {
      const { name, neg, pos } = joints[i % joints.length] as PersonJoint;
      const [, smaller, larger] = CURVES.find(([begin]) => name.startsWith(begin))!;
      return { smaller, larger, neg, pos };
    });
  }

  /** Before every physics step: how strong is every joint at the speed it has now? */
  update(): void {
    if (this.tireless) return;
    const limit = this.model.actuator_forcerange as Float64Array;
    const speeds = this.data.qvel as Float64Array;
    this.each.forEach(({ smaller, larger, neg, pos }, i) => {
      const speed = speeds[this.speedAt[i] as number] as number;
      limit[2 * i] = -neg * strengthLeft(-speed, smaller);
      limit[2 * i + 1] = pos * strengthLeft(speed, larger);
    });
  }
}
