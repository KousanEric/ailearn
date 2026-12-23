// Draws the physics model with plain shapes and poses it from qpos.
// Three.js's own scene graph does the forward kinematics.
import {
  BoxGeometry,
  type BufferGeometry,
  CapsuleGeometry,
  Group,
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

export class Figure {
  readonly root = new Group();
  private readonly nodes: Object3D[] = [];
  private readonly info: ModelInfo;
  private readonly turn = new Quaternion();
  private readonly q0 = new Quaternion();
  private readonly q1 = new Quaternion();

  constructor(info: ModelInfo) {
    this.info = info;
    makeSimSpace(this.root);
    const bone = new MeshStandardMaterial({ color: '#E6DEC9', roughness: 0.8 });
    const wood = new MeshStandardMaterial({ color: '#C8A06A', roughness: 0.6 });
    const steel = new MeshStandardMaterial({ color: '#4A5560', roughness: 0.5 });
    for (const [i, body] of info.bodies.entries()) {
      const node = new Object3D();
      node.name = body.name;
      node.position.fromArray(body.pos);
      readQuat(node.quaternion, body.quat);
      this.nodes.push(node);
      (i === 0 ? this.root : (this.nodes[body.parent] ?? this.root)).add(node);
    }
    for (const g of info.geoms) {
      if (g.shape === 'plane') continue; // the stage has its own floor
      const chairPart = /^(seat|backrest)$/.test(g.name) ? wood : /^(leg|post)_/.test(g.name) ? steel : bone;
      const mesh = new Mesh(shape(g), chairPart);
      mesh.position.fromArray(g.pos);
      readQuat(mesh.quaternion, g.quat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.nodes[g.body]?.add(mesh);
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

function lerp(a: Float32Array, b: Float32Array, i: number, mix: number): number {
  const x = a[i] ?? 0;
  return x + ((b[i] ?? 0) - x) * mix;
}
