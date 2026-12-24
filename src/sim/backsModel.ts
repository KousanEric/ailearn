// Physics model for "back to back": two people sit on the floor, back against back, elbows linked, and stand up.
// Axes: x = the way person A faces, B faces the other way; y = A's left; z = up. Origin: on the floor between them.
import { TIMESTEP } from './chairModel.ts';
import { personActuators, personXml } from './pairBody.ts';

/**
 * Sitting on the floor with the knees up, in degrees. The pelvis is rolled backwards and the waist is bent,
 * as in real people: nobody's hips bend far enough to sit like this with a straight back.
 */
export const FLOOR_SIT: Record<string, number> = { waist: 24, hip: 127, knee: 122.5, ankle: 26, shoulder: -21, elbow: 95, shoulder_out: 4 };
/** Backwards lean of the pelvis while sitting. */
export const FLOOR_LEAN = 22;
const HALF_GAP = 0.142; // pelvis to the plane between them

/** One link of two elbows. Slightly elastic. `backsAttempt.ts` opens it for good when the pull gets too strong. */
const link = (name: string, a: string, b: string): string => `<connect name="${name}" site1="${a}" site2="${b}" solref="0.03 1" solimp="0.9 0.95 0.005"/>`;

const PEOPLE = ['a_', 'b_'] as const;
const perPerson = (p: string): [string, string][] => [
  [`${p}foot_l`, `geom1="${p}foot_l" geom2="floor"`],
  [`${p}foot_r`, `geom1="${p}foot_r" geom2="floor"`],
  [`${p}bottom`, `geom1="${p}pelvis" geom2="floor"`],
  [`${p}all`, `subtree1="${p}pelvis" geom2="floor"`],
];
const FORCE_SENSORS: readonly (readonly [string, string])[] = [...PEOPLE.flatMap(perPerson), ['backs', 'subtree1="a_pelvis" subtree2="b_pelvis"']];
const DEPTH_SENSORS: readonly (readonly [string, string])[] = [
  ...PEOPLE.map((p) => [`${p}depth`, `subtree1="${p}pelvis" geom2="floor"`] as const),
  ['backs_depth', 'subtree1="a_pelvis" subtree2="b_pelvis"'],
];
export const BACKS_SENSORS: readonly string[] = FORCE_SENSORS.map(([n]) => n);
export const BACKS_DEPTHS: readonly string[] = DEPTH_SENSORS.map(([n]) => n);

/** `kilograms`: A and B. */
export function backsModelXml(kilograms: readonly [number, number] = [60, 60]): string {
  const z = 0.083;
  // Sparse sums are 2.5 times faster here and give the same movement. A pyramidal friction cone would be faster still,
  // but then the feet of two people leaning on each other creep 14 cm in 6 seconds instead of 0.4 mm.
  // Trunks touch the floor and the other trunk. Arms and legs touch only the floor.
  return `<mujoco model="backs">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="${TIMESTEP}" integrator="implicitfast" jacobian="sparse" cone="elliptic" impratio="100" iterations="20" ls_iterations="20"/>
  <worldbody>
    <geom name="floor" type="plane" size="10 10 0.1" contype="1" conaffinity="0" friction="0.9 0.005 0.0001" solref="0.01 1" priority="1"/>
    ${personXml({ prefix: 'a_', place: `pos="${HALF_GAP} 0 ${z}" euler="0 ${-FLOOR_LEAN} 0"`, kilograms: kilograms[0], trunk: [2, 5], limbs: [0, 1] })}
    ${personXml({ prefix: 'b_', place: `pos="${-HALF_GAP} 0 ${z}" euler="0 ${FLOOR_LEAN} 180"`, kilograms: kilograms[1], trunk: [4, 3], limbs: [0, 1] })}
  </worldbody>
  <equality>
    ${link('link_l', 'a_elbow_l', 'b_elbow_r')}
    ${link('link_r', 'a_elbow_r', 'b_elbow_l')}
  </equality>
  <actuator>
    ${personActuators('a_')}
    ${personActuators('b_')}
  </actuator>
  <sensor>
    ${FORCE_SENSORS.map(([name, spec]) => `<contact name="${name}" ${spec} num="1" reduce="netforce" data="found force"/>`).join('\n    ')}
    ${DEPTH_SENSORS.map(([name, spec]) => `<contact name="${name}" ${spec} num="1" reduce="mindist" data="dist"/>`).join('\n    ')}
  </sensor>
</mujoco>`;
}
