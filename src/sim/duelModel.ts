// Physics model for the hopping duel: everybody holds one ankle with both hands, hops on the other leg,
// and tries to bump the opponent out of a chalk ring. The same model with one person is for practising alone.
// Axes: A starts at minus x and looks along x, B stands opposite and looks back. y = A's left, z = up. Origin: middle of the ring.
import { LEN, TIMESTEP } from './chairModel.ts';
import { PERSON_JOINTS, personActuators, personXml } from './pairBody.ts';

export const RING = { radius: 1.5, apart: 1.5 } as const; // m

export type Side = 'l' | 'r';
const otherSide = (s: Side): Side => (s === 'l' ? 'r' : 'l');

/**
 * How they stand, in degrees, for the standing leg and for the held one. The held foot is in front of the other
 * thigh and the knee points outwards. The angles were calculated: the hands close exactly around the ankle,
 * the sole is flat, and the centre of mass is above the middle of the foot.
 */
const STANCE = {
  waist: 22.3,
  stand: { hip: 10.98, hip_out: -7.68, knee: 16, ankle: 4.93, ankle_roll: 7.54, shoulder: 21.5, shoulder_out: -12, shoulder_turn: -57, elbow: 35.3 },
  held: { hip: 106.3, hip_out: 30, hip_turn: 37, knee: 142, shoulder: 21.4, shoulder_out: -12, shoulder_turn: -43.7, elbow: 21.8 },
} as const;
/** What the muscles have to do for it, in N·m: without this, everybody would sag at the start. */
const LOAD = {
  waist: -38.3,
  stand: { hip: -56.2, hip_out: 58.8, hip_turn: -3.8, knee: 15.4, ankle: -35.7, ankle_roll: -0.9, shoulder: 0.6, elbow: 1.4 },
  held: { hip: 18.7, hip_out: -1.8, hip_turn: 4.1, knee: 3.1, shoulder: 0.4, elbow: 0.9 },
} as const;

const lookUp = (table: object, joint: string, stand: Side): number => {
  const [, kind, side] = /^(.*?)(?:_([lr]))?$/.exec(joint) as unknown as [string, string, Side | undefined];
  const part = side === undefined ? table : (table as Record<string, object>)[side === stand ? 'stand' : 'held'];
  const mirrored = side === undefined && kind !== 'waist' && stand === 'r' ? -1 : 1; // leaning and turning
  return mirrored * ((part as Record<string, number>)[kind] ?? 0);
};
/** For every joint in actuator order: its angle at the start, in degrees. */
export const stanceAngles = (stand: Side): number[] => PERSON_JOINTS.map((j) => lookUp(STANCE, j.name, stand));
/** And where its muscle has to pull to, so that it stays there. */
export const stanceTargets = (stand: Side): number[] => stanceAngles(stand).map((deg, i) => deg + ((lookUp(LOAD, PERSON_JOINTS[i]!.name, stand) / PERSON_JOINTS[i]!.kp) * 180) / Math.PI);

const NAMES = ['a_', 'b_'] as const;
const vec3 = (...xs: number[]): string => xs.map((x) => +x.toFixed(6)).join(' ');

/** Contact sensors: name, and what is measured. Each gives a number of contacts and a force, or the smallest distance. */
function sensors(stands: readonly Side[]): { forces: [string, string][]; depths: [string, string][] } {
  const forces: [string, string][] = [];
  const depths: [string, string][] = [];
  stands.forEach((stand, w) => {
    const p = NAMES[w] as string;
    forces.push([`${p}foot`, `geom1="${p}foot_${stand}" geom2="floor"`], [`${p}held`, `geom1="${p}foot_${otherSide(stand)}" geom2="floor"`], [`${p}all`, `subtree1="${p}pelvis" geom2="floor"`]);
    depths.push([`${p}depth`, `subtree1="${p}pelvis" geom2="floor"`]);
  });
  if (stands.length === 2) {
    forces.push(['bump', 'subtree1="a_pelvis" subtree2="b_pelvis"'], ['a_head', 'geom1="a_head" subtree2="b_pelvis"'], ['b_head', 'geom1="b_head" subtree2="a_pelvis"']);
    depths.push(['between', 'subtree1="a_pelvis" subtree2="b_pelvis"']);
  }
  return { forces, depths };
}
/** Where a contact sensor's numbers start in the list of measurements. */
export function duelSensor(name: string, people: number): number {
  const { forces, depths } = sensors((['l', 'l'] as const).slice(0, people));
  const force = forces.findIndex(([n]) => n === name);
  if (force >= 0) return 4 * force;
  const depth = depths.findIndex(([n]) => n === name);
  if (depth < 0) throw new Error(`no sensor ${name}`);
  return 4 * forces.length + depth;
}

/** `stands`: which leg everybody stands on. One entry for practising alone, two for a duel. */
export function duelModelXml(stands: readonly Side[] = ['l', 'l']): string {
  const grips: string[] = [];
  const pairs: string[] = [];
  const people = stands.map((stand, w) => {
    const p = NAMES[w] as string;
    const held = otherSide(stand);
    const x = stands.length === 1 ? 0 : (w === 0 ? -0.5 : 0.5) * RING.apart;
    let xml = personXml({ prefix: p, place: `pos="${vec3(x, 0, 1)}"${w === 1 ? ' euler="0 0 180"' : ''}`, trunk: w === 0 ? [2, 5] : [4, 3], limbs: w === 0 ? [2, 5] : [4, 3] });
    const insert = (before: string, what: string): void => {
      if (!xml.includes(before)) throw new Error(`the body has no ${before}`);
      xml = xml.replace(before, what + before);
    };
    for (const hand of ['l', 'r'] as const) {
      const side = hand === 'l' ? 1 : -1;
      insert(`<site name="${p}elbow_${hand}"/>`, `<site name="${p}hand_${hand}" pos="${vec3(0, 0, -LEN.forearm - 0.07)}"/>`);
      insert(`<geom name="${p}shank_${held}"`, `<site name="${p}ankle_${hand}" pos="${vec3(0, 0.03 * side, -LEN.shank + 0.05)}"/>`);
      grips.push(`<connect name="${p}grip_${hand}" site1="${p}hand_${hand}" site2="${p}ankle_${hand}" solref="0.03 1" solimp="0.9 0.95 0.005"/>`);
    }
    // The held leg must not go through the thigh of the other one, or through the belly.
    for (const [a, b] of [['foot', 'thigh'], ['shank', 'thigh']] as const) pairs.push(`<pair geom1="${p}${a}_${held}" geom2="${p}${b}_${stand}" condim="3" friction="0.4 0.4 0.005 0.0001 0.0001" solref="0.01 1"/>`);
    pairs.push(`<pair geom1="${p}foot_${held}" geom2="${p}pelvis" condim="3" friction="0.4 0.4 0.005 0.0001 0.0001" solref="0.01 1"/>`);
    return xml;
  });
  const { forces, depths } = sensors(stands);
  return `<mujoco model="duel">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="${TIMESTEP}" integrator="implicitfast" jacobian="sparse" cone="elliptic" impratio="100" iterations="20" ls_iterations="20"/>
  <worldbody>
    <geom name="floor" type="plane" size="10 10 0.1" contype="1" conaffinity="0" friction="0.9 0.005 0.0001" solref="0.01 1" priority="1"/>
    ${people.join('\n    ')}
  </worldbody>
  <contact>
    ${pairs.join('\n    ')}
  </contact>
  <equality>
    ${grips.join('\n    ')}
  </equality>
  <actuator>
    ${stands.map((_, w) => personActuators(NAMES[w] as string)).join('\n    ')}
  </actuator>
  <sensor>
    ${forces.map(([name, spec]) => `<contact name="${name}" ${spec} num="1" reduce="netforce" data="found force"/>`).join('\n    ')}
    ${depths.map(([name, spec]) => `<contact name="${name}" ${spec} num="1" reduce="mindist" data="dist"/>`).join('\n    ')}
  </sensor>
</mujoco>`;
}
