// Physics model for the log-rolling duel: two people stand on the same log, two metres apart, and everybody's steps
// also turn it under the feet of the other one. The same model with one person is for practising alone.
// Axes: the log lies along y and turns around it. Everybody looks along x. z = up. Origin: on the floor, below the
// middle of the log. The person in place 0 is at plus y and has the middle line on the right, place 1 is the mirror image.
import { LEN, TIMESTEP } from './chairModel.ts';
import { PERSON_JOINTS, personActuators, personXml } from './pairBody.ts';

export const LOG = {
  radius: 0.19, // m, with its carpet
  length: 3.7, // m, with the round ends
  mass: 160, // kg
  /** The axis lies in two bearings, so high above the floor of the gym. */
  height: 0.48, // m
  /** Everybody stands so far from the middle line, with the feet so far apart. */
  place: 1, // m
  feetApart: 0.35, // m
  /** The bearings slow the log down like water would, N·m·s/rad. */
  drag: 1,
  /** Carpet and shoe soles together give way this much before the hard wood begins. */
  carpet: 0.01, // m
} as const;
/**
 * A foot that stamps on the log comes down so fast that it would be deep in the wood before the engine notices.
 * So this event is calculated twice as finely as the others: so many small steps in each of the usual ones.
 */
export const FINER = 2;
/** Gymnastic mats lie under it. */
export const MAT = 0.06; // m
export const LOG_TOP = LOG.height + LOG.radius;
/** Kilograms times square metres: a full cylinder around its own axis. */
export const LOG_INERTIA = (LOG.mass * LOG.radius ** 2) / 2;

export type Place = 0 | 1;
/** Which leg is the one next to the middle line. */
export const INNER: readonly ['r', 'l'] = ['r', 'l'];

/**
 * The legs slant outwards so far that the feet are as far apart as they should be, in degrees: the arc sine of
 * (feetApart / 2 - 0.09) / (thigh + shank). Written down as a number, because browsers may differ in its last digit.
 */
export const SLANT = 5.844732209624824;
/**
 * How they stand at the start, in degrees: knees bent, arms a little out to the sides. The hips were calculated:
 * the soles are flat, and the centre of mass is above the highest line of the log.
 */
const STANCE: Record<string, number> = { waist: 10, hip: 13.66, knee: 30, ankle: 16.34, hip_out: SLANT, ankle_roll: -SLANT, shoulder_out: 25, elbow: 30 };
/** What the muscles have to do for it, in N·m: without this, everybody would sag at the start. */
const LOAD: Record<string, number> = { waist: -17.2, hip: -8.2, knee: -14.3, ankle: -17.7, hip_out: -19.8, hip_turn: 3.9, shoulder: -0.2, shoulder_out: 4.4, shoulder_turn: 0.6, elbow: 0.6 };
const kindOf = (joint: string): string => joint.replace(/_[lr]$/, '');
/** For every joint in actuator order: its angle at the start, in degrees. */
export const ROLL_STANCE: readonly number[] = PERSON_JOINTS.map((j) => STANCE[kindOf(j.name)] ?? 0);
/** And where its muscle has to pull to, so that it stays there. */
export const ROLL_TARGETS: readonly number[] = PERSON_JOINTS.map((j, i) => ROLL_STANCE[i]! + (((LOAD[kindOf(j.name)] ?? 0) / j.kp) * 180) / Math.PI);

const NAMES = ['a_', 'b_'] as const;
const vec3 = (...xs: number[]): string => xs.map((x) => +x.toFixed(6)).join(' ');

/**
 * The sole that stands on the log: two rows of small balls, 3 cm apart. A flat box on a round log would touch it in
 * one or two points that jump around. The balls give the same grip wherever the foot rolls over the log.
 */
const BALL = 0.012;
const ROWS = [-0.032, 0.032];
const HEEL = -LEN.foot * 0.26;
const PER_ROW = 9;
const balls = (p: string, side: string): string =>
  ROWS.flatMap((y, r) =>
    Array.from({ length: PER_ROW }, (_, i) => {
      const x = HEEL + BALL + (i * (LEN.foot - 2 * BALL)) / (PER_ROW - 1);
      return `<geom name="${p}ball_${side}_${r * PER_ROW + i}" type="sphere" size="${BALL}" pos="${vec3(x, y, -LEN.ankleHeight + BALL)}" contype="0" conaffinity="8" mass="0" solref="0.01 1"/>`;
    }),
  ).join('');

/** Contact sensors: name, what is measured, and how the contacts are put together. */
function sensors(people: number): [string, string, string][] {
  const out: [string, string, string][] = [];
  for (const p of NAMES.slice(0, people)) {
    for (const side of ['l', 'r']) out.push([`${p}foot_${side}`, `body1="${p}foot_${side}" geom2="log"`, 'netforce'], [`${p}deep_${side}`, `body1="${p}foot_${side}" geom2="log"`, 'mindist']);
    // Everything from the pelvis on down the tree, so the feet too.
    out.push([`${p}log`, `subtree1="${p}pelvis" geom2="log"`, 'netforce'], [`${p}mat`, `subtree1="${p}pelvis" geom2="mat"`, 'netforce']);
  }
  if (people === 2) out.push(['bump', 'subtree1="a_pelvis" subtree2="b_pelvis"', 'mindist']);
  return out;
}
/** Every sensor gives: how many contacts, the force (3), the distance, and where (3). */
const DATA = 'found force dist pos';
export const SENSOR = { force: 1, dist: 4, pos: 5, size: 8 } as const;
/** Where a contact sensor's numbers start in the list of measurements. */
export function rollSensor(name: string, people: number): number {
  const i = sensors(people).findIndex(([n]) => n === name);
  if (i < 0) throw new Error(`no sensor ${name}`);
  return i * SENSOR.size;
}

export function rollModelXml(places: readonly Place[] = [0, 1]): string {
  const pairs: string[] = [];
  const people = places.map((place, w) => {
    const p = NAMES[w] as string;
    const trunk = w === 0 ? ([2, 13] as const) : ([4, 11] as const);
    let xml = personXml({ prefix: p, place: `pos="${vec3(0, place === 0 ? LOG.place : -LOG.place, 1.5)}"`, trunk, limbs: trunk });
    for (const side of ['l', 'r'] as const) {
      const foot = `<geom name="${p}foot_${side}" contype="${trunk[0]}" conaffinity="${trunk[1]}"`;
      if (!xml.includes(foot)) throw new Error('the body has no foot');
      // The sole itself touches the mat and the opponent, but the log only meets the balls below it.
      xml = xml.replace(foot, balls(p, side) + foot.replace(`conaffinity="${trunk[1]}"`, `conaffinity="${trunk[1] - 8}"`));
    }
    for (const part of ['shank', 'foot']) pairs.push(`<pair geom1="${p}${part}_l" geom2="${p}${part}_r" condim="3" friction="0.4 0.4 0.005 0.0001 0.0001" solref="0.01 1"/>`);
    return xml;
  });
  const half = LOG.length / 2 - LOG.radius;
  const side = (LOG.mass * (3 * LOG.radius ** 2 + LOG.length ** 2)) / 12;
  return `<mujoco model="roll">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="${TIMESTEP / FINER}" integrator="implicitfast" jacobian="sparse" cone="elliptic" impratio="100" iterations="20" ls_iterations="20"/>
  <worldbody>
    <geom name="mat" type="plane" size="10 10 0.1" pos="0 0 ${MAT}" contype="1" conaffinity="0" friction="0.9 0.005 0.0001" solref="0.02 1" priority="1"/>
    <body name="log" pos="${vec3(0, 0, LOG.height)}">
      <joint name="turn" type="hinge" axis="0 1 0" damping="${LOG.drag}"/>
      <inertial pos="0 0 0" mass="${LOG.mass}" diaginertia="${vec3(side, LOG_INERTIA, side)}"/>
      <geom name="log" type="capsule" size="${LOG.radius - LOG.carpet}" fromto="${vec3(0, -half, 0, 0, half, 0)}" contype="8" conaffinity="0" friction="1.1 0.005 0.0001" solref="0.005 1" margin="${LOG.carpet}" priority="1" mass="0"/>
    </body>
    ${people.join('\n    ')}
  </worldbody>
  <contact>
    ${pairs.join('\n    ')}
  </contact>
  <actuator>
    ${places.map((_, w) => personActuators(NAMES[w] as string)).join('\n    ')}
  </actuator>
  <sensor>
    ${sensors(places.length).map(([name, spec, reduce]) => `<contact name="${name}" ${spec} num="1" reduce="${reduce}" data="${DATA}"/>`).join('\n    ')}
  </sensor>
</mujoco>`;
}
