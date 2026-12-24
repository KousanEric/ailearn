// What ties the two runners together: a cloth band around both shins, where the physics connects them.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { LEN } from '../sim/chairModel.ts';
import { BAND_UP } from '../sim/raceModel.ts';

const CLOTH = new MeshStandardMaterial({ color: '#D8572A', roughness: 0.9, side: DoubleSide });
const HALF_WIDTH = 0.026;
/** A little wider than the shin itself (4.2 cm), so that they do not cut into each other. */
const AROUND = 0.045;
const ARC = 12;
const POINTS = 2 * (ARC + 1);

/**
 * One loop: half of it lies around one shin, half around the other, and between them it runs straight.
 * Each half moves with its own shin, so the band is drawn exactly where the two legs really are.
 */
export class Band {
  readonly mesh: Mesh;
  private readonly at = new BufferAttribute(new Float32Array(POINTS * 2 * 3), 3);
  private readonly p = new Vector3();
  constructor() {
    const g = new BufferGeometry();
    g.setAttribute('position', this.at);
    const faces: number[] = [];
    for (let i = 0; i < POINTS; i++) {
      const a = 2 * i;
      const b = 2 * ((i + 1) % POINTS);
      faces.push(a, b, a + 1, b, b + 1, a + 1);
    }
    g.setIndex(faces);
    this.mesh = new Mesh(g, CLOTH);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  /** `legs`: where the tied shin of A and that of B are, in the space this mesh is in. A is on the left. */
  update(legs: readonly [Matrix4, Matrix4]): void {
    let n = 0;
    legs.forEach((leg, who) => {
      for (let i = 0; i <= ARC; i++) {
        // Half a circle on the side away from the partner, then straight on to the other shin.
        const turn = Math.PI * (who + i / ARC);
        for (const up of [HALF_WIDTH, -HALF_WIDTH]) {
          this.p.set(Math.cos(turn) * AROUND, Math.sin(turn) * AROUND, -LEN.shank + BAND_UP + up).applyMatrix4(leg);
          this.at.setXYZ(n++, this.p.x, this.p.y, this.p.z);
        }
      }
    });
    this.at.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}
