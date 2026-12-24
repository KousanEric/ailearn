// The ring for the hopping duel: a circle of chalk on the gym floor, drawn by hand.
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { RING } from '../sim/duelModel.ts';
import { simToWorld } from './coords.ts';
import { chalk } from './textures.ts';

const WIDE = 0.05;
const PARTS = 160;

/** The outer edge of the line is the edge of the ring, as the judge sees it. */
export function chalkRing(): Mesh {
  const [points, uvs, faces]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i <= PARTS; i++) {
    const a = (2 * Math.PI * i) / PARTS;
    for (const r of [RING.radius - WIDE, RING.radius]) {
      points.push(...simToWorld(r * Math.cos(a), r * Math.sin(a), 0.0009).toArray());
      uvs.push(i / PARTS, r === RING.radius ? 1 : 0);
    }
    if (i < PARTS) faces.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(points, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  g.setIndex(faces);
  g.computeVertexNormals();
  const line = new Mesh(g, new MeshStandardMaterial({ map: chalk(), transparent: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4 }));
  line.receiveShadow = true;
  return line;
}
