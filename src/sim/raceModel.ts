// Physics model for the three-legged race: two people side by side, their inner legs tied together above the ankles.
// Axes: x = the way they run, y = left, z = up. Origin: on the start line, in the middle of the lane.
// A runs on the left and has the right leg tied, B runs on the right and has the left leg tied.
import { LEN, TIMESTEP } from './chairModel.ts';
import { PERSON_JOINTS, personActuators, personXml } from './pairBody.ts';

/** From the middle of the lane to the middle of each person: their shoulders almost touch. */
export const HALF_APART = 0.21;
/** Where the band is: this far above the ankle, and this far from the middle of each shin, so that the shoes have room. */
export const BAND_UP = 0.1;
const BAND_SIDE = 0.059;
/**
 * The tied legs slant towards each other. In degrees: the arc sine of (HALF_APART - 0.09 - BAND_SIDE) / (thigh + shank - BAND_UP).
 * Written down as a number, because browsers may differ in its last digit.
 */
export const SLANT = 4.762584141752174;

export type Side = 'l' | 'r';
/** Which leg of A and of B is tied. */
export const TIED: readonly [Side, Side] = ['r', 'l'];

/**
 * How they stand at the start, in degrees. Knees slightly bent. The arms next to each other go over the
 * partner's shoulders, behind the neck. Arms are held like this by their own muscles, nothing ties them.
 */
export function standing(joint: string, tied: Side): number {
  const kind = joint.replace(/_[lr]$/, '');
  const inner = joint.endsWith(`_${tied}`);
  const angles: Record<string, number> = {
    hip: 8, knee: 16, ankle: 8,
    ...(inner ? { hip_out: SLANT, ankle_roll: -SLANT, shoulder_out: 92, shoulder: -8, elbow: 25 } : { shoulder_out: 6, elbow: 35 }),
  };
  return angles[kind] ?? 0;
}
/** For every joint of A, then of B, in actuator order: its angle at the start. */
export const STAND: readonly number[] = TIED.flatMap((tied) => PERSON_JOINTS.map((j) => standing(j.name, tied)));

const PEOPLE = ['a_', 'b_'] as const;
/** Pairs of bodies that could pass through each other: the legs of one person, and the tied legs. */
const LEGS = ['shank', 'foot'].flatMap((part) => [
  [`a_${part}_l`, `a_${part}_r`],
  [`b_${part}_l`, `b_${part}_r`],
  [`a_${part}_r`, `b_${part}_l`],
]) as [string, string][];
const FORCES: readonly (readonly [string, string])[] = PEOPLE.flatMap((p) => [
  [`${p}foot_l`, `geom1="${p}foot_l" geom2="floor"`],
  [`${p}foot_r`, `geom1="${p}foot_r" geom2="floor"`],
  [`${p}all`, `subtree1="${p}pelvis" geom2="floor"`],
] as [string, string][]);
const DEPTHS: readonly (readonly [string, string])[] = [
  ...PEOPLE.map((p) => [`${p}depth`, `subtree1="${p}pelvis" geom2="floor"`] as const),
  ['between', 'subtree1="a_pelvis" subtree2="b_pelvis"'],
];
/** Where a contact sensor's numbers start in the list of measurements. */
export function raceSensor(name: string): number {
  const force = FORCES.findIndex(([n]) => n === name);
  if (force >= 0) return 4 * force;
  const depth = DEPTHS.findIndex(([n]) => n === name);
  if (depth < 0) throw new Error(`no sensor ${name}`);
  return 4 * FORCES.length + depth;
}

export function raceModelXml(): string {
  const person = (p: string, side: 1 | -1, trunk: readonly [number, number]): string =>
    personXml({ prefix: p, place: `pos="${vec3(0, side * HALF_APART, 1)}"`, trunk, limbs: [0, 1] });
  // The place on the shin where the band sits. Both people have one, and the band keeps the two together.
  const site = (body: string, side: 1 | -1): string => `name="${body}" pos="${vec3(0, side * BAND_SIDE, -LEN.shank + BAND_UP)}"`;
  const withBand = (xml: string, p: string, leg: Side): string =>
    xml.replace(`<geom name="${p}shank_${leg}"`, `<site ${site(`${p}band`, p === 'a_' ? -1 : 1)}/><geom name="${p}shank_${leg}"`);
  return `<mujoco model="race">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="${TIMESTEP}" integrator="implicitfast" jacobian="sparse" cone="elliptic" impratio="100" iterations="20" ls_iterations="20"/>
  <worldbody>
    <geom name="floor" type="plane" size="30 10 0.1" contype="1" conaffinity="0" friction="0.9 0.005 0.0001" solref="0.01 1" priority="1"/>
    ${withBand(person('a_', 1, [2, 5]), 'a_', 'r')}
    ${withBand(person('b_', -1, [4, 3]), 'b_', 'l')}
  </worldbody>
  <contact>
    ${LEGS.map(([a, b]) => `<pair geom1="${a}" geom2="${b}" condim="3" friction="0.4 0.4 0.005 0.0001 0.0001" solref="0.01 1"/>`).join('\n    ')}
  </contact>
  <equality>
    <connect name="band" site1="a_band" site2="b_band" solref="0.03 1" solimp="0.9 0.95 0.005"/>
  </equality>
  <actuator>
    ${personActuators('a_')}
    ${personActuators('b_')}
  </actuator>
  <sensor>
    ${FORCES.map(([name, spec]) => `<contact name="${name}" ${spec} num="1" reduce="netforce" data="found force"/>`).join('\n    ')}
    ${DEPTHS.map(([name, spec]) => `<contact name="${name}" ${spec} num="1" reduce="mindist" data="dist"/>`).join('\n    ')}
  </sensor>
</mujoco>`;
}
const vec3 = (...xs: number[]): string => xs.map((x) => +x.toFixed(6)).join(' ');
