// Physics model for "toss and catch": three people and a soft practice dummy. Nobody is tied to anybody and nothing
// sticks: the model has no constraint between two bodies at all, so whatever holds the dummy up is contact and friction.
// Axes: the dummy lies along x with its head towards minus x, face up. z = up. Origin: on the floor below its hips.
// A and B (the bases) stand on both sides of it and look at each other, C (the back) stands behind its head.
import { LEN, MASS_FRACTION, TIMESTEP, boxInertial, limbInertial, vec } from './chairModel.ts';
import { PERSON_JOINTS, personActuators, personXml } from './pairBody.ts';

export const TOSS_PEOPLE = ['a_', 'b_', 'c_'] as const;

/** The dummy has the size of the person who will be tossed one day: 1.55 m. */
export const DUMMY = {
  height: 1.55, // m
  /** Its weight at the beginning, and the weight of a person of this size, kg. */
  light: 20,
  heavy: 45,
  /** Its cover is padded: it gives way this much before anything hard begins. */
  padding: 0.015, // m
} as const;
/** Six arms in a small space often hit each other. Skin and sleeves give way this much before bone meets bone. */
const SKIN = 0.01; // m
const S = DUMMY.height / 1.7;
const TRUNK = LEN.hipToShoulder * S;
const WAIST = 0.1 * S;
const [THIGH, SHANK, UPPER, FORE] = [LEN.thigh * S, LEN.shank * S, LEN.upperArm * S, (LEN.forearm + LEN.hand * 0.6) * S];

/**
 * Where everybody stands: the middle of the pelvis (x, y) and the direction they look in, in degrees around z.
 * The bases are shifted a little against each other, so that their arms lie side by side and not on top of each other.
 */
export const PLACES: readonly { x: number; y: number; looks: number }[] = [
  { x: 0.07, y: 0.47, looks: -90 },
  { x: -0.07, y: -0.47, looks: 90 },
  { x: -0.85, y: 0, looks: 0 },
];

/** A joint of the dummy: rope and foam, no muscles. Stiffness in N·m/rad, damping in N·m·s/rad, all angles in degrees. */
interface Soft {
  readonly name: string;
  readonly axis: string;
  readonly min: number;
  readonly max: number;
  readonly rest: number;
  readonly stiff: number;
  readonly damp: number;
}
const both = (name: string, axis: readonly [string, string], j: Omit<Soft, 'name' | 'axis'>): Soft[] => [
  { name: `${name}_l`, axis: axis[0], ...j },
  { name: `${name}_r`, axis: axis[1], ...j },
];
/** Bending is plus, as for people. */
export const DUMMY_JOINTS: readonly Soft[] = [
  { name: 'waist', axis: '0 1 0', min: -10, max: 40, rest: 5, stiff: 250, damp: 12 },
  ...both('hip', ['0 -1 0', '0 -1 0'], { min: -10, max: 110, rest: 25, stiff: 60, damp: 5 }),
  ...both('knee', ['0 1 0', '0 1 0'], { min: 0, max: 120, rest: 15, stiff: 25, damp: 2 }),
  ...both('shoulder', ['0 -1 0', '0 -1 0'], { min: -30, max: 120, rest: 20, stiff: 12, damp: 1 }),
  ...both('shoulder_out', ['1 0 0', '-1 0 0'], { min: -5, max: 80, rest: 0, stiff: 12, damp: 1 }),
];

/** Who collides with whom: everybody with the floor and with everybody else, but not with themselves. */
const BITS = [2, 4, 8, 16] as const;
const EVERYBODY = 2 + 4 + 8 + 16;
const bits = (who: 0 | 1 | 2 | 3): readonly [number, number] => [BITS[who], 1 + EVERYBODY - BITS[who]];

function dummyXml(kilograms: number): string {
  const m = MASS_FRACTION;
  const [contype, conaffinity] = bits(3);
  const pad = DUMMY.padding;
  // What is drawn is the outside of the padding. The hard part inside is smaller by the padding.
  const skin = `contype="${contype}" conaffinity="${conaffinity}" friction="0.6 0.005 0.0001" solref="0.01 1" solimp="0.97 0.99 0.01" margin="${pad}" priority="1" mass="0"`;
  const hinges = (body: string, side = ''): string =>
    DUMMY_JOINTS.filter((j) => j.name === body + side || j.name === `${body}_out${side}`)
      .map((j) => `<joint name="d_${j.name}" type="hinge" axis="${j.axis}" range="${j.min} ${j.max}" stiffness="${j.stiff}" springref="${j.rest}" damping="${j.damp}" armature="0.01"/>`)
      .join('');
  const capsule = (name: string, radius: number, ...ends: number[]): string => `<geom name="d_${name}" ${skin} type="capsule" size="${+(radius - pad).toFixed(4)}" fromto="${vec(...ends)}"/>`;
  const leg = (side: 'l' | 'r'): string => `
      <body name="d_thigh_${side}" pos="${vec(0, side === 'l' ? 0.082 : -0.082, 0)}">
        ${hinges('hip', `_${side}`)}
        ${limbInertial(kilograms * m.thigh, THIGH, 0.433, 0.323)}
        ${capsule(`thigh_${side}`, 0.06, 0, 0, -0.03, 0, 0, -THIGH)}
        <body name="d_shank_${side}" pos="${vec(0, 0, -THIGH)}">
          ${hinges('knee', `_${side}`)}
          ${limbInertial(kilograms * (m.shank + m.foot), SHANK, 0.55, 0.35)}
          ${capsule(`shank_${side}`, 0.045, 0, 0, -0.02, 0, 0, -SHANK)}
          ${capsule(`foot_${side}`, 0.035, 0, 0, -SHANK - 0.02, 0.13, 0, -SHANK - 0.03)}
        </body>
      </body>`;
  const arm = (side: 'l' | 'r'): string => {
    const s = side === 'l' ? 1 : -1;
    return `
        <body name="d_arm_${side}" pos="${vec(0, s * 0.165, TRUNK - WAIST)}">
          ${hinges('shoulder', `_${side}`)}
          ${limbInertial(kilograms * (m.upperArm + m.forearm + m.hand), UPPER + FORE, 0.45, 0.3)}
          ${capsule(`arm_${side}`, 0.036, 0, 0, 0, 0, 0, -UPPER)}
          ${capsule(`fore_${side}`, 0.032, 0, 0, -UPPER, 0.13, -s * 0.06, -UPPER - FORE * 0.88)}
        </body>`;
  };
  return `
    <body name="d_pelvis" pos="0 0 2">
      <freejoint name="d_free"/>
      ${boxInertial('-0.01 0 0.04', kilograms * 0.142, 0.17, 0.27, 0.18)}
      ${capsule('pelvis', 0.082, -0.01, -0.06, 0, -0.01, 0.06, 0)}
      ${leg('l')}
      ${leg('r')}
      <body name="d_chest" pos="${vec(0, 0, WAIST)}">
        ${hinges('waist')}
        ${boxInertial(vec(0, 0, 0.2), kilograms * (m.trunk - 0.142), 0.18, 0.29, TRUNK - WAIST)}
        ${capsule('belly', 0.085, 0, -0.05, 0.04, 0, 0.05, 0.04)}
        ${capsule('ribs', 0.1, 0, -0.05, 0.19, 0, 0.05, 0.19)}
        ${capsule('collar', 0.065, 0, -0.1, 0.32, 0, 0.1, 0.32)}
        <body name="d_head" pos="${vec(0.01, 0, TRUNK - WAIST + 0.17)}">
          ${boxInertial('0 0 0', kilograms * m.headNeck, 0.18, 0.16, 0.24)}
          <geom name="d_head" ${skin} type="sphere" size="${(0.098 - pad).toFixed(4)}" pos="0 0 0.02"/>
        </body>
        ${arm('l')}
        ${arm('r')}
      </body>
    </body>`;
}

/** What a contact sensor measures, and how the contacts are put together. */
type Sensor = readonly [name: string, what: string, reduce: 'netforce' | 'mindist'];
const SENSORS: readonly Sensor[] = [
  ...TOSS_PEOPLE.flatMap((p): Sensor[] => [
    [`${p}foot_l`, `body1="${p}foot_l" geom2="floor"`, 'netforce'],
    [`${p}foot_r`, `body1="${p}foot_r" geom2="floor"`, 'netforce'],
    [`${p}floor`, `subtree1="${p}pelvis" geom2="floor"`, 'netforce'], // with the feet
    [`${p}arm_l`, `subtree1="${p}upper_arm_l" subtree2="d_pelvis"`, 'netforce'],
    [`${p}arm_r`, `subtree1="${p}upper_arm_r" subtree2="d_pelvis"`, 'netforce'],
    [`${p}all`, `subtree1="${p}pelvis" subtree2="d_pelvis"`, 'netforce'], // with the arms
    [`${p}head`, `body1="${p}head" subtree2="d_pelvis"`, 'netforce'],
    [`${p}deep`, `subtree1="${p}pelvis" subtree2="d_pelvis"`, 'mindist'],
  ]),
  ['d_floor', 'subtree1="d_pelvis" geom2="floor"', 'netforce'],
  ...(['ab', 'ac', 'bc'] as const).map(([p, q]): Sensor => [`${p}${q}`, `subtree1="${p}_pelvis" subtree2="${q}_pelvis"`, 'mindist']),
];
/** Every sensor gives: how many contacts, the force on the second one (3), and the smallest distance. */
export const TOSS_SENSOR = { force: 1, dist: 4, size: 5 } as const;
export function tossSensor(name: string): number {
  const i = SENSORS.findIndex(([n]) => n === name);
  if (i < 0) throw new Error(`no sensor ${name}`);
  return i * TOSS_SENSOR.size;
}

export function tossModelXml(kilograms: number = DUMMY.heavy): string {
  const people = PLACES.map(({ x, y, looks }, w) => {
    const xml = personXml({ prefix: TOSS_PEOPLE[w]!, place: `pos="${vec(x, y, 1)}" euler="0 0 ${looks}"`, trunk: bits(w as 0 | 1 | 2), limbs: bits(w as 0 | 1 | 2) });
    const soft = xml.replace(/(<geom name="[abc]_(?:upper_arm|forearm|hand)_[lr]")/g, `$1 margin="${SKIN}"`);
    if (soft.length === xml.length) throw new Error('the body has no arms');
    return soft;
  });
  const legs = TOSS_PEOPLE.flatMap((p) => ['shank', 'foot'].map((part) => `<pair geom1="${p}${part}_l" geom2="${p}${part}_r" condim="3" friction="0.4 0.4 0.005 0.0001 0.0001" solref="0.01 1"/>`));
  return `<mujoco model="toss">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="${TIMESTEP}" integrator="implicitfast" jacobian="sparse" cone="elliptic" impratio="100" iterations="20" ls_iterations="20"/>
  <worldbody>
    <geom name="floor" type="plane" size="10 10 0.1" contype="1" conaffinity="0" friction="0.9 0.005 0.0001" solref="0.01 1" priority="1"/>
    ${people.join('\n    ')}
    ${dummyXml(kilograms)}
  </worldbody>
  <contact>
    ${legs.join('\n    ')}
  </contact>
  <actuator>
    ${TOSS_PEOPLE.map(personActuators).join('\n    ')}
  </actuator>
  <sensor>
    ${SENSORS.map(([name, what, reduce]) => `<contact name="${name}" ${what} num="1" reduce="${reduce}" data="found force dist"/>`).join('\n    ')}
  </sensor>
</mujoco>`;
}
export const TOSS_JOINTS = PERSON_JOINTS.length;
