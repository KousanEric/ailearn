// Reads public/skeleton.bin, which scripts/bones/build.ts makes from the shapes in scripts/bones/skeleton.ts.
import { BufferAttribute, BufferGeometry, Color } from 'three';

interface Entry {
  body: string;
  detail: number;
  vertices: number;
  triangles: number;
  lo: [number, number, number];
  size: number;
  at: number;
}
/** One geometry for every moving part, by the name of that part in the physics model. */
export type Bones = ReadonlyMap<string, BufferGeometry>;

const OPEN = new Color('#E6DEC9');
const GAP = new Color('#7d6a4c'); // the gaps between bones are a little darker

export async function loadBones(detail: 'close' | 'crowd'): Promise<Bones> {
  const r = await fetch(`${import.meta.env.BASE_URL}skeleton.bin`);
  if (!r.ok) throw new Error(`skeleton.bin: ${r.status}`);
  const data = await r.arrayBuffer();
  const length = new DataView(data).getUint32(0, true);
  const entries = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as Entry[];
  const bones = new Map<string, BufferGeometry>();
  for (const e of entries) {
    if (e.detail !== (detail === 'close' ? 0 : 1)) continue;
    const at = 4 + length + e.at;
    const points = new Uint16Array(data, at, e.vertices * 4);
    const normals = new Int8Array(data, at + e.vertices * 8, e.vertices * 4);
    const index = new Uint16Array(data, at + e.vertices * 12, e.triangles * 3);
    bones.set(e.body, build(e, points, normals, index, 1));
    if (e.body.endsWith('_l')) bones.set(e.body.replace(/_l$/, '_r'), build(e, points, normals, index, -1));
  }
  return bones;
}

function build(e: Entry, points: Uint16Array, normals: Int8Array, index: Uint16Array, side: 1 | -1): BufferGeometry {
  const position = new Float32Array(e.vertices * 3);
  const normal = new Int8Array(e.vertices * 4);
  const color = new Uint8Array(e.vertices * 4);
  for (let v = 0; v < e.vertices; v++) {
    for (let c = 0; c < 3; c++) {
      const flip = c === 1 ? side : 1; // y points to the figure's left
      position[3 * v + c] = flip * ((e.lo[c] as number) + ((points[4 * v + c] as number) / 65535) * e.size);
      normal[4 * v + c] = flip * (normals[4 * v + c] as number);
    }
    const light = Math.min(1, ((points[4 * v + 3] as number) / 65535) * 1.12) ** 1.1;
    color[4 * v] = 255 * (GAP.r + (OPEN.r - GAP.r) * light);
    color[4 * v + 1] = 255 * (GAP.g + (OPEN.g - GAP.g) * light);
    color[4 * v + 2] = 255 * (GAP.b + (OPEN.b - GAP.b) * light);
    color[4 * v + 3] = 255;
  }
  let triangles = index;
  if (side < 0) {
    triangles = index.slice(); // a mirror image has to be wound the other way round
    for (let i = 0; i < triangles.length; i += 3) [triangles[i + 1], triangles[i + 2]] = [triangles[i + 2] as number, triangles[i + 1] as number];
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 4, true));
  g.setAttribute('color', new BufferAttribute(color, 4, true));
  g.setIndex(new BufferAttribute(triangles, 1));
  return g;
}
