// Physics model for the chair event: one person sitting on a four-legged school chair.
//
// Axes (MuJoCo): x = the way the person faces, y = the person's left, z = up.
// Origin: on the floor, halfway between the two back chair legs.
// Degrees of freedom: person 6 + 11 joints, chair 6 = 23.

export const HEIGHT = 1.7; // m
export const MASS = 60; // kg
export const TIMESTEP = 0.004; // s, 250 Hz physics
export const STEPS_PER_ACTION = 5; // 50 Hz control

/** Share of body mass, one side. From the spec; they add up to 100 %. */
export const MASS_FRACTION = {
  headNeck: 0.081,
  trunk: 0.497,
  upperArm: 0.028,
  forearm: 0.016,
  hand: 0.006,
  thigh: 0.1,
  shank: 0.0465,
  foot: 0.0145,
} as const;

/** Segment lengths in metres. Hand, ankle and trunk come from Winter's tables. */
export const LEN = {
  upperArm: 0.186 * HEIGHT,
  forearm: 0.146 * HEIGHT,
  hand: 0.108 * HEIGHT,
  thigh: 0.245 * HEIGHT,
  shank: 0.246 * HEIGHT,
  foot: 0.152 * HEIGHT,
  ankleHeight: 0.039 * HEIGHT,
  hipToShoulder: 0.288 * HEIGHT,
} as const;

/** A sling holds a person between the shoulders: this far above the origin of the chest. */
export const SLING_AT = LEN.hipToShoulder - 0.1;

export const CHAIR = {
  mass: 5,
  seatHeight: 0.46,
  seatBack: 0.04, // x of the rear edge of the seat
  seatFront: 0.41,
  seatHalfWidth: 0.19,
  frontLegX: 0.39, // back legs stand at x = 0
  legHalfWidth: 0.17,
  legRadius: 0.0125,
  backTop: 0.8,
} as const;

/** Joint range in degrees, torque limits in N·m (negative / positive direction). */
interface JointSpec {
  readonly min: number;
  readonly max: number;
  readonly torqueNeg: number;
  readonly torquePos: number;
  readonly kp: number;
  readonly kv: number;
}

// Positive = flexion for every joint; for the ankle, positive = toes up.
// Limits are for a healthy adult of about 60 kg, not a superhuman.
export const JOINTS = {
  waist: { min: -20, max: 35, torqueNeg: 170, torquePos: 110, kp: 400, kv: 30 },
  hip: { min: -10, max: 115, torqueNeg: 170, torquePos: 110, kp: 300, kv: 20 },
  knee: { min: 0, max: 140, torqueNeg: 180, torquePos: 90, kp: 250, kv: 14 },
  ankle: { min: -45, max: 20, torqueNeg: 120, torquePos: 35, kp: 150, kv: 6 },
  shoulder: { min: -50, max: 170, torqueNeg: 60, torquePos: 60, kp: 70, kv: 4 },
  elbow: { min: 0, max: 140, torqueNeg: 45, torquePos: 60, kp: 50, kv: 2.5 },
} as const satisfies Record<string, JointSpec>;

export type JointName = keyof typeof JOINTS;

/** The 6 left-right symmetric actions, in network output order. */
export const ACTIONS: readonly JointName[] = ['waist', 'hip', 'knee', 'ankle', 'shoulder', 'elbow'];

/**
 * Normal sitting, in degrees. The person starts here.
 * A 1.70 m person without shoes is slightly too short for a 0.46 m seat, so the
 * heels are a little off the floor and the front of the foot carries the weight.
 */
export const SIT_POSE: Record<JointName, number> = {
  waist: -2,
  hip: 76,
  knee: 82,
  ankle: -14,
  shoulder: 22,
  elbow: 55,
};

/** Backwards lean of the trunk while sitting against the backrest. */
export const SIT_LEAN = 6;

const f = (v: number): string => (Math.abs(v) < 1e-12 ? '0' : v.toFixed(6).replace(/\.?0+$/, ''));
export const vec = (...v: number[]): string => v.map(f).join(' ');

/** Explicit inertia from Winter's centre-of-mass and gyration tables (limb hangs along -z). */
export function limbInertial(mass: number, length: number, com: number, gyration: number): string {
  const along = mass * (gyration * length) ** 2;
  return `<inertial pos="${vec(0, 0, -com * length)}" mass="${f(mass)}" diaginertia="${vec(along, along, along * 0.12)}"/>`;
}

export function boxInertial(pos: string, mass: number, x: number, y: number, z: number): string {
  const k = mass / 12;
  return `<inertial pos="${pos}" mass="${f(mass)}" diaginertia="${vec(k * (y * y + z * z), k * (x * x + z * z), k * (x * x + y * y))}"/>`;
}

function joint(name: string, spec: JointSpec, axis: string): string {
  return `<joint name="${name}" type="hinge" axis="${axis}" range="${spec.min} ${spec.max}" damping="1" armature="0.01"/>`;
}

function leg(side: 'l' | 'r'): string {
  const y = side === 'l' ? 0.09 : -0.09;
  const m = MASS_FRACTION;
  const toe = LEN.foot * 0.74; // ankle to toe tip
  const heel = LEN.foot * 0.26;
  const sole = -LEN.ankleHeight;
  // The foot collides through a box, so the sole is flat and the toes and heel are its edges.
  return `
      <body name="thigh_${side}" pos="${vec(0, y, 0)}">
        ${joint(`hip_${side}`, JOINTS.hip, '0 -1 0')}
        ${limbInertial(MASS * m.thigh, LEN.thigh, 0.433, 0.323)}
        <geom name="thigh_${side}" class="body" type="capsule" size="0.055" fromto="${vec(0, 0, -0.04, 0, 0, -LEN.thigh)}"/>
        <body name="shank_${side}" pos="${vec(0, 0, -LEN.thigh)}">
          ${joint(`knee_${side}`, JOINTS.knee, '0 1 0')}
          ${limbInertial(MASS * m.shank, LEN.shank, 0.433, 0.302)}
          <geom name="shank_${side}" class="body" type="capsule" size="0.042" fromto="${vec(0, 0, -0.02, 0, 0, -LEN.shank + 0.02)}"/>
          <body name="foot_${side}" pos="${vec(0, 0, -LEN.shank)}">
            ${joint(`ankle_${side}`, JOINTS.ankle, '0 -1 0')}
            ${boxInertial(vec((toe - heel) / 2, 0, sole * 0.6), MASS * m.foot, LEN.foot, 0.09, 0.06)}
            <geom name="foot_${side}" class="body" type="box" size="${vec(LEN.foot / 2, 0.045, 0.02)}" pos="${vec((toe - heel) / 2, 0, sole + 0.02)}"/>
          </body>
        </body>
      </body>`;
}

function arm(side: 'l' | 'r'): string {
  const s = side === 'l' ? 1 : -1;
  const m = MASS_FRACTION;
  const reach = LEN.forearm + LEN.hand;
  const armMass = MASS * (m.forearm + m.hand);
  // Forearm and hand are one rigid body: the spec has no wrist joint.
  const com = (m.forearm * 0.43 * LEN.forearm + m.hand * (LEN.forearm + 0.5 * LEN.hand)) / (m.forearm + m.hand);
  // Arms hang 8 degrees away from the trunk so that they clear the seat.
  return `
        <body name="upper_arm_${side}" pos="${vec(0, s * 0.19, LEN.hipToShoulder - WAIST_Z)}" euler="${vec(s * 8, 0, 0)}">
          ${joint(`shoulder_${side}`, JOINTS.shoulder, '0 -1 0')}
          ${limbInertial(MASS * m.upperArm, LEN.upperArm, 0.436, 0.322)}
          <geom name="upper_arm_${side}" class="body" type="capsule" size="0.036" fromto="${vec(0, 0, 0, 0, 0, -LEN.upperArm)}"/>
          <body name="forearm_${side}" pos="${vec(0, 0, -LEN.upperArm)}">
            ${joint(`elbow_${side}`, JOINTS.elbow, '0 -1 0')}
            ${limbInertial(armMass, reach, com / reach, 0.3)}
            <geom name="forearm_${side}" class="body" type="capsule" size="0.029" fromto="${vec(0, 0, 0, 0, 0, -LEN.forearm)}"/>
            <geom name="hand_${side}" class="body" type="capsule" size="0.026" fromto="${vec(0, 0, -LEN.forearm - 0.02, 0, 0, -reach + 0.026)}"/>
          </body>
        </body>`;
}

const WAIST_Z = 0.1; // waist joint above the hip joint
const PELVIS_MASS = MASS * 0.142; // the spec's trunk, split at the waist as in Winter
const CHEST_MASS = MASS * (MASS_FRACTION.trunk - 0.142);
const HEAD_MASS = MASS * MASS_FRACTION.headNeck;
const HEAD_Z = LEN.hipToShoulder - WAIST_Z + 0.19;

function chair(): string {
  const c = CHAIR;
  const z = c.seatHeight;
  const r = c.legRadius;
  const legGeom = (name: string, x: number, topX: number, y: number): string =>
    `<geom name="${name}" class="chair" type="capsule" size="${r}" mass="0.45" fromto="${vec(x, y, r, topX, y, z - 0.03)}"/>`;
  const rear = c.seatBack - 0.035;
  return `
    <body name="chair" pos="0 0 0">
      <freejoint name="chair_free"/>
      <geom name="seat" class="chair" type="box" mass="1.5" size="${vec((c.seatFront - c.seatBack) / 2, c.seatHalfWidth, 0.009)}" pos="${vec((c.seatFront + c.seatBack) / 2, 0, z - 0.009)}"/>
      <geom name="backrest" class="chair" type="box" mass="0.8" size="${vec(0.008, 0.18, 0.1)}" pos="${vec(rear - 0.012, 0, 0.7)}" euler="0 -6 0"/>
      <body name="chair_frame">
        ${legGeom('leg_bl', 0, c.seatBack + 0.02, c.legHalfWidth)}
        ${legGeom('leg_br', 0, c.seatBack + 0.02, -c.legHalfWidth)}
        ${legGeom('leg_fl', c.frontLegX, c.seatFront - 0.05, c.legHalfWidth)}
        ${legGeom('leg_fr', c.frontLegX, c.seatFront - 0.05, -c.legHalfWidth)}
        <geom name="post_l" class="chair" type="capsule" size="${r}" mass="0.45" fromto="${vec(c.seatBack + 0.02, c.legHalfWidth, z - 0.03, rear - 0.03, c.legHalfWidth, c.backTop)}"/>
        <geom name="post_r" class="chair" type="capsule" size="${r}" mass="0.45" fromto="${vec(c.seatBack + 0.02, -c.legHalfWidth, z - 0.03, rear - 0.03, -c.legHalfWidth, c.backTop)}"/>
        <site name="front_l" pos="${vec(c.frontLegX, c.legHalfWidth, 0)}"/>
        <site name="front_r" pos="${vec(c.frontLegX, -c.legHalfWidth, 0)}"/>
      </body>
    </body>`;
}

function actuators(): string {
  const one = (name: string, s: JointSpec): string =>
    `<position name="${name}" joint="${name}" kp="${s.kp}" kv="${s.kv}" ctrlrange="${s.min} ${s.max}" forcerange="${-s.torqueNeg} ${s.torquePos}"/>`;
  const rows: string[] = [];
  for (const name of ACTIONS) {
    if (name === 'waist') rows.push(one('waist', JOINTS.waist));
    else for (const side of ['l', 'r']) rows.push(one(`${name}_${side}`, JOINTS[name]));
  }
  return rows.join('\n    ').replace(/ctrlrange="(\S+) (\S+)"/g, (_, a: string, b: string) => {
    const rad = Math.PI / 180; // actuator ranges are always in radians
    return `ctrlrange="${f(Number(a) * rad)} ${f(Number(b) * rad)}"`;
  });
}

/** Everything the judge and the network need to know about contact, without reading data.contact. */
const SENSORS: readonly (readonly [name: string, spec: string])[] = [
  ['foot_l_floor', 'geom1="foot_l" geom2="floor"'],
  ['foot_r_floor', 'geom1="foot_r" geom2="floor"'],
  ['person_floor', 'subtree1="pelvis" geom2="floor"'],
  ['pelvis_seat', 'geom1="pelvis" geom2="seat"'],
  ['forearm_l_chair', 'body1="forearm_l" subtree2="chair"'],
  ['forearm_r_chair', 'body1="forearm_r" subtree2="chair"'],
  ['shin_l_legs', 'body1="shank_l" body2="chair_frame"'],
  ['shin_r_legs', 'body1="shank_r" body2="chair_frame"'],
  ['foot_l_chair', 'body1="foot_l" subtree2="chair"'],
  ['foot_r_chair', 'body1="foot_r" subtree2="chair"'],
];
export const SENSOR_NAMES: readonly string[] = SENSORS.map(([name]) => name);
/** Deepest overlap of the person with the floor and with the chair. One number each, after the others. */
const OVERLAP_SENSORS: readonly (readonly [name: string, spec: string])[] = [
  ['overlap_floor', 'subtree1="pelvis" geom2="floor"'],
  ['overlap_chair', 'subtree1="pelvis" subtree2="chair"'],
];
export const SENSOR_STRIDE = 4; // found, force xyz (a net-force sensor does not report overlap)

export function chairModelXml(contact = 'cone="elliptic" impratio="100"'): string {
  const trunk = LEN.hipToShoulder;
  return `<mujoco model="chair">
  <compiler angle="degree" autolimits="true"/>
  <option timestep="${TIMESTEP}" integrator="implicitfast" ${contact} iterations="20" ls_iterations="20"/>
  <default>
    <!-- Contact pairs: person-floor, person-chair, chair-floor. Never person-person. -->
    <default class="body"><geom contype="2" conaffinity="5" friction="0.6 0.005 0.0001" density="0"/></default>
    <default class="chair"><geom contype="4" conaffinity="3" friction="0.6 0.005 0.0001"/></default>
  </default>
  <worldbody>
    <!-- priority 1: the floor alone decides floor friction, so it can be randomised -->
    <geom name="floor" type="plane" size="10 10 0.1" contype="1" conaffinity="6" friction="0.85 0.005 0.0001" solref="0.01 1" priority="1"/>
    ${chair()}
    <body name="pelvis" pos="0.155 0 0.545">
      <freejoint name="pelvis_free"/>
      ${boxInertial('-0.01 0 0.04', PELVIS_MASS, 0.18, 0.3, 0.2)}
      <geom name="pelvis" class="body" type="capsule" size="0.075" fromto="-0.02 -0.08 0 -0.02 0.08 0"/>
      ${leg('l')}
      ${leg('r')}
      <body name="chest" pos="${vec(0, 0, WAIST_Z)}">
        ${joint('waist', JOINTS.waist, '0 1 0')}
        ${boxInertial('0 0 0.225', CHEST_MASS, 0.19, 0.32, trunk - WAIST_Z)}
        <geom name="belly" class="body" type="capsule" size="0.08" fromto="-0.01 -0.06 0.04 -0.01 0.06 0.04"/>
        <geom name="ribs" class="body" type="capsule" size="0.1" fromto="0 -0.05 0.21 0 0.05 0.21"/>
        <geom name="collar" class="body" type="capsule" size="0.06" fromto="0 -0.12 0.35 0 0.12 0.35"/>
        <body name="head" pos="${vec(0.01, 0, HEAD_Z)}">
          ${boxInertial('0 0 0', HEAD_MASS, 0.2, 0.17, 0.27)}
          <geom name="head" class="body" type="sphere" size="0.1" pos="0 0 0.02"/>
        </body>
        ${arm('l')}
        ${arm('r')}
      </body>
    </body>
  </worldbody>
  <actuator>
    ${actuators()}
  </actuator>
  <sensor>
    ${SENSORS.map(([name, spec]) => `<contact name="${name}" ${spec} num="1" reduce="netforce" data="found force"/>`).join('\n    ')}
    ${OVERLAP_SENSORS.map(([name, spec]) => `<contact name="${name}" ${spec} num="1" reduce="mindist" data="dist"/>`).join('\n    ')}
  </sensor>
</mujoco>`;
}
