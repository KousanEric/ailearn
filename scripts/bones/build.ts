// Makes public/skeleton.bin from the shapes in skeleton.ts:  node scripts/bones/build.ts
// The file: length of the description (4 bytes), the description (JSON), then all numbers.
import { mkdirSync, writeFileSync } from 'node:fs';
import { mesh } from './mesh.ts';
import { PARTS } from './skeleton.ts';

interface Entry { body: string; detail: number; vertices: number; triangles: number; lo: number[]; size: number; at: number }
const entries: Entry[] = [];
const chunks: Uint8Array[] = [];
let at = 0;
const only = process.argv[2];
for (const { body, shape, box, cell } of PARTS) {
  if (only && !body.startsWith(only)) continue;
  for (const detail of [0, 1]) {
    const t0 = performance.now();
    // In the crowd, thin bones would fall through the coarse net, so everything is a little thicker there.
    const m = mesh(shape, box, cell[detail]!, detail ? 0.0032 : 0);
    const vertices = m.light.length;
    if (vertices > 65535) throw new Error(`${body}: too many points`);
    const lo = [...box[0]];
    const size = Math.max(...box[1].map((v, c) => v - box[0][c]!));
    const p = new Uint16Array(vertices * 4); // x y z, and the light in the gaps
    const n = new Int8Array(vertices * 4);
    for (let v = 0; v < vertices; v++) {
      for (let c = 0; c < 3; c++) {
        p[4 * v + c] = Math.max(0, Math.min(65535, Math.round(((m.positions[3 * v + c]! - lo[c]!) / size) * 65535)));
        n[4 * v + c] = Math.round(m.normals[3 * v + c]! * 127);
      }
      p[4 * v + 3] = Math.round(Math.max(0, m.light[v]!) * 65535);
    }
    const index = Uint16Array.from(m.index);
    for (const a of [p, n, index]) chunks.push(new Uint8Array(a.buffer));
    const bytes = p.byteLength + n.byteLength + index.byteLength;
    entries.push({ body, detail, vertices, triangles: index.length / 3, lo, size, at });
    at += bytes;
    if (at % 4) (chunks.push(new Uint8Array(4 - (at % 4))), (at += 4 - (at % 4)));
    console.log(`${body} ${detail ? 'crowd' : 'close'}: ${vertices} points, ${index.length / 3} triangles, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  }
}
let text = JSON.stringify(entries);
text += ' '.repeat((4 - (text.length % 4)) % 4);
const out = new Uint8Array(4 + text.length + at);
new DataView(out.buffer).setUint32(0, text.length, true);
out.set(new TextEncoder().encode(text), 4);
let to = 4 + text.length;
for (const c of chunks) (out.set(c, to), (to += c.length));
const root = `${import.meta.dirname}/../../public`;
mkdirSync(root, { recursive: true });
writeFileSync(`${root}/skeleton.bin`, out);
console.log(`${(out.length / 1e6).toFixed(2)} MB, close-up ${entries.filter((e) => !e.detail).reduce((s, e) => s + e.triangles, 0)} triangles, crowd ${entries.filter((e) => e.detail).reduce((s, e) => s + e.triangles, 0)}`);
