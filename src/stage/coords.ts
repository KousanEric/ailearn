// The only place that converts between MuJoCo and Three.js conventions.
//   MuJoCo:   z up, quaternions stored w x y z
//   Three.js: y up, quaternions stored x y z w
// Everything from the simulation lives inside one group that is turned once, so
// positions inside that group need no conversion at all.
import { type Object3D, type Quaternion, Vector3 } from 'three';

/** Turn a group so that MuJoCo coordinates can be used inside it: x stays, z becomes up. */
export function makeSimSpace(group: Object3D): void {
  group.rotation.set(-Math.PI / 2, 0, 0);
  group.updateMatrixWorld(true);
}

/** Read a MuJoCo quaternion (w x y z) into a Three.js one. */
export function readQuat(out: Quaternion, a: ArrayLike<number>, at = 0): Quaternion {
  return out.set(a[at + 1] ?? 0, a[at + 2] ?? 0, a[at + 3] ?? 0, a[at] ?? 1);
}

/** Position of a MuJoCo point in the Three.js world, for cameras and labels. */
export function simToWorld(x: number, y: number, z: number): Vector3 {
  return new Vector3(x, z, -y);
}
