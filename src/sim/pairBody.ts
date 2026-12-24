// One person for the events with two people: the same size, weight and shape as in the chair event,
// but with 23 joints, because standing, walking and pushing need sideways movements and turns too.
// Everything has a prefix, so two of them fit into one world.
import { LEN, MASS, MASS_FRACTION, boxInertial, limbInertial, vec } from './chairModel.ts';

interface Hinge {
  readonly axis: string;
  readonly min: number;
  readonly max: number;
  /** Strongest torque in N·m, towards smaller and towards larger angles. For a healthy adult, not a superhuman. */
  readonly neg: number;
  readonly pos: number;
  readonly kp: number;
  readonly kv: number;
}
export interface PersonJoint extends Hinge {
  readonly name: string;
}

// Bending: plus is flexion, and toes up for the ankle. Leaning and turning: plus is outwards, on both sides.
const [Y, BACK_Y, X, Z] = ['0 1 0', '0 -1 0', '1 0 0', '0 0 1'];
const MIRROR: Record<string, string> = { [X]: '-1 0 0', [Z]: '0 0 -1' };
const both = (name: string, h: Hinge): PersonJoint[] => [
  { name: `${name}_l`, ...h },
  { name: `${name}_r`, ...h, axis: MIRROR[h.axis] ?? h.axis },
];
/**
 * All 23 joints, in actuator order. The first 11 bend forwards and backwards, in the same order as in
 * the chair event: waist, hips, knees, ankles, shoulders, elbows. Limits are those of the chair event,
 * except that waist, hips, knees and ankles bend a little further: sitting on the floor with flat feet needs it.
 */
export const PERSON_JOINTS: readonly PersonJoint[] = [
  { name: 'waist', axis: Y, min: -20, max: 45, neg: 170, pos: 110, kp: 400, kv: 30 },
  ...both('hip', { axis: BACK_Y, min: -15, max: 135, neg: 170, pos: 110, kp: 300, kv: 20 }),
  ...both('knee', { axis: Y, min: 0, max: 145, neg: 180, pos: 90, kp: 250, kv: 14 }),
  ...both('ankle', { axis: BACK_Y, min: -45, max: 35, neg: 120, pos: 35, kp: 150, kv: 6 }),
  ...both('shoulder', { axis: BACK_Y, min: -60, max: 170, neg: 60, pos: 60, kp: 70, kv: 4 }),
  ...both('elbow', { axis: BACK_Y, min: 0, max: 140, neg: 45, pos: 60, kp: 50, kv: 2.5 }),
  { name: 'waist_lean', axis: X, min: -25, max: 25, neg: 110, pos: 110, kp: 400, kv: 25 },
  { name: 'waist_turn', axis: Z, min: -30, max: 30, neg: 60, pos: 60, kp: 200, kv: 10 },
  ...both('hip_out', { axis: X, min: -20, max: 45, neg: 90, pos: 90, kp: 250, kv: 15 }),
  ...both('hip_turn', { axis: Z, min: -30, max: 40, neg: 40, pos: 40, kp: 100, kv: 4 }),
  ...both('ankle_roll', { axis: X, min: -20, max: 20, neg: 30, pos: 30, kp: 80, kv: 3 }),
  ...both('shoulder_out', { axis: X, min: -15, max: 120, neg: 50, pos: 50, kp: 70, kv: 4 }),
  ...both('shoulder_turn', { axis: Z, min: -70, max: 70, neg: 25, pos: 25, kp: 40, kv: 2 }),
];
/** The joints that bend forwards and backwards. */
export const BENDING = 11;
/** Numbers that describe one person: where the pelvis is (7), then one angle per joint. */
export const PERSON_QPOS = 7 + PERSON_JOINTS.length;
export const PERSON_QVEL = 6 + PERSON_JOINTS.length;

const WAIST_Z = 0.1;
const TRUNK = LEN.hipToShoulder;

export interface PersonOptions {
  prefix: string;
  /** Where the pelvis starts. */
  place: string;
  kilograms?: number;
  /** MuJoCo collision bits (contype and conaffinity) of trunk and head, and of arms and legs. */
  trunk: readonly [number, number];
  limbs: readonly [number, number];
}

export function personXml({ prefix: p, place, kilograms = MASS, trunk, limbs }: PersonOptions): string {
  const m = MASS_FRACTION;
  const w = kilograms;
  const hinges = (body: string, side = ''): string =>
    PERSON_JOINTS.filter((j) => j.name === body + side || new RegExp(`^${body}_(lean|out|turn|roll)${side}$`).test(j.name))
      .map((j) => `<joint name="${p}${j.name}" type="hinge" axis="${j.axis}" range="${j.min} ${j.max}" damping="1" armature="0.01"/>`)
      .join('');
  const bits = ([contype, conaffinity]: readonly [number, number]): string => `contype="${contype}" conaffinity="${conaffinity}" friction="0.6 0.005 0.0001" solref="0.01 1" mass="0"`;
  const [T, L] = [bits(trunk), bits(limbs)];

  const leg = (side: 'l' | 'r'): string => {
    const toe = LEN.foot * 0.74;
    const heel = LEN.foot * 0.26;
    const sole = -LEN.ankleHeight;
    return `
      <body name="${p}thigh_${side}" pos="${vec(0, side === 'l' ? 0.09 : -0.09, 0)}">
        ${hinges('hip', `_${side}`)}
        ${limbInertial(w * m.thigh, LEN.thigh, 0.433, 0.323)}
        <geom name="${p}thigh_${side}" ${L} type="capsule" size="0.055" fromto="${vec(0, 0, -0.04, 0, 0, -LEN.thigh)}"/>
        <body name="${p}shank_${side}" pos="${vec(0, 0, -LEN.thigh)}">
          ${hinges('knee', `_${side}`)}
          ${limbInertial(w * m.shank, LEN.shank, 0.433, 0.302)}
          <geom name="${p}shank_${side}" ${L} type="capsule" size="0.042" fromto="${vec(0, 0, -0.02, 0, 0, -LEN.shank + 0.02)}"/>
          <body name="${p}foot_${side}" pos="${vec(0, 0, -LEN.shank)}">
            ${hinges('ankle', `_${side}`)}
            ${boxInertial(vec((toe - heel) / 2, 0, sole * 0.6), w * m.foot, LEN.foot, 0.09, 0.06)}
            <geom name="${p}foot_${side}" ${L} type="box" size="${vec(LEN.foot / 2, 0.045, 0.02)}" pos="${vec((toe - heel) / 2, 0, sole + 0.02)}"/>
          </body>
        </body>
      </body>`;
  };
  const arm = (side: 'l' | 'r'): string => {
    const s = side === 'l' ? 1 : -1;
    const reach = LEN.forearm + LEN.hand;
    const com = (m.forearm * 0.43 * LEN.forearm + m.hand * (LEN.forearm + 0.5 * LEN.hand)) / (m.forearm + m.hand);
    return `
        <body name="${p}upper_arm_${side}" pos="${vec(0, s * 0.19, TRUNK - WAIST_Z)}" euler="${vec(s * 8, 0, 0)}">
          ${hinges('shoulder', `_${side}`)}
          ${limbInertial(w * m.upperArm, LEN.upperArm, 0.436, 0.322)}
          <geom name="${p}upper_arm_${side}" ${L} type="capsule" size="0.036" fromto="${vec(0, 0, 0, 0, 0, -LEN.upperArm)}"/>
          <body name="${p}forearm_${side}" pos="${vec(0, 0, -LEN.upperArm)}">
            ${hinges('elbow', `_${side}`)}
            ${limbInertial(w * (m.forearm + m.hand), reach, com / reach, 0.3)}
            <geom name="${p}forearm_${side}" ${L} type="capsule" size="0.029" fromto="${vec(0, 0, 0, 0, 0, -LEN.forearm)}"/>
            <geom name="${p}hand_${side}" ${L} type="capsule" size="0.026" fromto="${vec(0, 0, -LEN.forearm - 0.02, 0, 0, -reach + 0.026)}"/>
            <site name="${p}elbow_${side}"/>
          </body>
        </body>`;
  };
  return `
    <body name="${p}pelvis" ${place}>
      <freejoint name="${p}free"/>
      ${boxInertial('-0.01 0 0.04', w * 0.142, 0.18, 0.3, 0.2)}
      <geom name="${p}pelvis" ${T} type="capsule" size="0.075" fromto="-0.02 -0.08 0 -0.02 0.08 0"/>
      ${leg('l')}
      ${leg('r')}
      <body name="${p}chest" pos="${vec(0, 0, WAIST_Z)}">
        ${hinges('waist')}
        ${boxInertial('0 0 0.225', w * (m.trunk - 0.142), 0.19, 0.32, TRUNK - WAIST_Z)}
        <geom name="${p}belly" ${T} type="capsule" size="0.08" fromto="-0.01 -0.06 0.04 -0.01 0.06 0.04"/>
        <geom name="${p}ribs" ${T} type="capsule" size="0.1" fromto="0 -0.05 0.21 0 0.05 0.21"/>
        <geom name="${p}collar" ${T} type="capsule" size="0.06" fromto="0 -0.12 0.35 0 0.12 0.35"/>
        <body name="${p}head" pos="${vec(0.01, 0, TRUNK - WAIST_Z + 0.19)}">
          ${boxInertial('0 0 0', w * m.headNeck, 0.2, 0.17, 0.27)}
          <geom name="${p}head" ${T} type="sphere" size="0.1" pos="0 0 0.02"/>
        </body>
        ${arm('l')}
        ${arm('r')}
      </body>
    </body>`;
}

export function personActuators(p: string): string {
  const rad = (deg: number): string => ((deg * Math.PI) / 180).toFixed(6);
  return PERSON_JOINTS.map(
    (j) => `<position name="${p}${j.name}" joint="${p}${j.name}" kp="${j.kp}" kv="${j.kv}" ctrlrange="${rad(j.min)} ${rad(j.max)}" forcerange="${-j.neg} ${j.pos}"/>`,
  ).join('\n    ');
}
