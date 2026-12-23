// Draws the physics model with plain shapes and poses it from qpos.
// Three.js's own scene graph does the forward kinematics.
import {
  BoxGeometry,
  type BufferGeometry,
  CapsuleGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import type { GeomInfo, ModelInfo } from '../sim/modelInfo.ts';
import { makeSimSpace, readQuat } from './coords.ts';

function shape(g: GeomInfo): BufferGeometry {
  const [a = 0, b = 0, c = 0] = g.size;
  if (g.shape === 'sphere') return new SphereGeometry(a, 24, 16);
  if (g.shape === 'box') return new BoxGeometry(2 * a, 2 * b, 2 * c);
  // MuJoCo capsules point along z, Three.js ones along y.
  return new CapsuleGeometry(a, 2 * b, 8, 16).rotateX(Math.PI / 2);
}

const BONE = new MeshStandardMaterial({ color: '#E6DEC9', roughness: 0.8 });
const WOOD = new MeshStandardMaterial({ color: '#B98B52', roughness: 0.6 });
const STEEL = new MeshStandardMaterial({ color: '#4A5560', roughness: 0.5 });
const material = (g: GeomInfo): MeshStandardMaterial =>
  /^(seat|backrest)$/.test(g.name) ? WOOD : /^(leg|post)_/.test(g.name) ? STEEL : BONE;

/** The joints without any visible parts. */
class Skeleton {
  readonly root = new Group();
  protected readonly nodes: Object3D[] = [];
  protected readonly info: ModelInfo;
  private readonly turn = new Quaternion();
  private readonly q0 = new Quaternion();
  private readonly q1 = new Quaternion();

  constructor(info: ModelInfo) {
    this.info = info;
    makeSimSpace(this.root);
    for (const [i, body] of info.bodies.entries()) {
      const node = new Object3D();
      node.name = body.name;
      node.position.fromArray(body.pos);
      readQuat(node.quaternion, body.quat);
      this.nodes.push(node);
      (i === 0 ? this.root : (this.nodes[body.parent] ?? this.root)).add(node);
    }
  }

  /** Show the state between two physics states; mix = 0 is `a`, mix = 1 is `b`. */
  pose(a: Float32Array, b: Float32Array, mix: number): void {
    const axis = new Vector3();
    for (const [i, body] of this.info.bodies.entries()) {
      const node = this.nodes[i];
      const j = body.joint;
      if (!node || !j) continue;
      const at = j.qposAdr;
      if (j.kind === 'free') {
        node.position.set(lerp(a, b, at, mix), lerp(a, b, at + 1, mix), lerp(a, b, at + 2, mix));
        readQuat(this.q0, a, at + 3);
        readQuat(this.q1, b, at + 3);
        node.quaternion.copy(this.q0).slerp(this.q1, mix);
      } else {
        readQuat(node.quaternion, body.quat);
        this.turn.setFromAxisAngle(axis.fromArray(j.axis), lerp(a, b, at, mix));
        node.quaternion.multiply(this.turn);
      }
    }
  }
}

/** One visible person and chair. */
export class Figure extends Skeleton {
  constructor(info: ModelInfo) {
    super(info);
    for (const g of info.geoms) {
      if (g.shape === 'plane') continue; // the stage has its own floor
      const mesh = new Mesh(shape(g), material(g));
      mesh.position.fromArray(g.pos);
      readQuat(mesh.quaternion, g.quat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.nodes[g.body]?.add(mesh);
    }
  }
}

/** Many figures drawn together: one draw call per body part instead of one per part per person. */
export class Crowd {
  readonly root = new Group();
  readonly members: CrowdMember[];
  private readonly parts: { mesh: InstancedMesh; body: number; local: Matrix4 }[] = [];
  private readonly m = new Matrix4();

  constructor(info: ModelInfo, count: number) {
    this.members = Array.from({ length: count }, () => new CrowdMember(info));
    for (const g of info.geoms) {
      if (g.shape === 'plane') continue;
      const mesh = new InstancedMesh(shape(g), material(g), count);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      const local = new Matrix4().compose(new Vector3().fromArray(g.pos), readQuat(new Quaternion(), g.quat), new Vector3(1, 1, 1));
      this.parts.push({ mesh, body: g.body, local });
    }
  }

  /** Call after posing the members. */
  update(): void {
    this.members.forEach((s, i) => {
      s.root.updateMatrixWorld(true);
      for (const p of this.parts) p.mesh.setMatrixAt(i, this.m.multiplyMatrices(s.world(p.body), p.local));
    });
    for (const p of this.parts) p.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class CrowdMember extends Skeleton {
  world(body: number): Matrix4 {
    return (this.nodes[body] ?? this.root).matrixWorld;
  }
}

function lerp(a: Float32Array, b: Float32Array, i: number, mix: number): number {
  const x = a[i] ?? 0;
  return x + ((b[i] ?? 0) - x) * mix;
}
