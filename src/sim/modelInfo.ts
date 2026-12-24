// A plain-data description of the model, so the stage can draw it without MuJoCo.
import type { MainModule, MjModel } from '@mujoco/mujoco';

export interface JointInfo {
  kind: 'free' | 'hinge';
  qposAdr: number;
  axis: number[];
}
export interface BodyInfo {
  name: string;
  parent: number;
  pos: number[];
  quat: number[]; // w x y z, as in MuJoCo
  /** In the order in which they turn the body. All of them turn it around its own origin. */
  joints: JointInfo[];
}
export interface GeomInfo {
  name: string;
  body: number;
  shape: 'plane' | 'sphere' | 'capsule' | 'box';
  size: number[];
  pos: number[];
  quat: number[];
}
export interface ModelInfo {
  nq: number;
  bodies: BodyInfo[];
  geoms: GeomInfo[];
}

export function describeModel(mj: MainModule, model: MjModel): ModelInfo {
  const slice = (a: unknown, i: number, n: number): number[] => Array.from((a as Float64Array).subarray(i * n, i * n + n));
  const at = (a: unknown, i: number): number => (a as Int32Array)[i] ?? 0;
  const shapes = new Map<number, GeomInfo['shape']>([
    [mj.mjtGeom.mjGEOM_PLANE.value, 'plane'],
    [mj.mjtGeom.mjGEOM_SPHERE.value, 'sphere'],
    [mj.mjtGeom.mjGEOM_CAPSULE.value, 'capsule'],
    [mj.mjtGeom.mjGEOM_BOX.value, 'box'],
  ]);
  const bodies: BodyInfo[] = [];
  for (let b = 0; b < model.nbody; b++) {
    const joints = Array.from({ length: at(model.body_jntnum, b) }, (_, k): JointInfo => {
      const j = at(model.body_jntadr, b) + k;
      const free = at(model.jnt_type, j) === mj.mjtJoint.mjJNT_FREE.value;
      return { kind: free ? 'free' : 'hinge', qposAdr: at(model.jnt_qposadr, j), axis: slice(model.jnt_axis, j, 3) };
    });
    bodies.push({
      name: mj.mj_id2name(model, mj.mjtObj.mjOBJ_BODY.value, b),
      parent: at(model.body_parentid, b),
      pos: slice(model.body_pos, b, 3),
      quat: slice(model.body_quat, b, 4),
      joints,
    });
  }
  const geoms: GeomInfo[] = [];
  for (let g = 0; g < model.ngeom; g++) {
    const shape = shapes.get(at(model.geom_type, g));
    if (!shape) throw new Error(`geom ${g} has a shape the stage cannot draw`);
    geoms.push({
      name: mj.mj_id2name(model, mj.mjtObj.mjOBJ_GEOM.value, g),
      body: at(model.geom_bodyid, g),
      shape,
      size: slice(model.geom_size, g, 3),
      pos: slice(model.geom_pos, g, 3),
      quat: slice(model.geom_quat, g, 4),
    });
  }
  return { nq: model.nq, bodies, geoms };
}
