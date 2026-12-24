// Turns a shape into triangles ("surface nets"): cut space into small cells, put one point into every cell
// the surface passes through, pull it exactly onto the surface, and connect neighbours.
import type { P, Shape } from './shapes.ts';

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  /** 1 in the open, darker in gaps between bones. */
  light: Float32Array;
  index: Uint32Array;
}

const BLOCK = 8;

export function slope(s: Shape, x: number, y: number, z: number): P {
  const h = 0.0004;
  const gx = s(x + h, y, z) - s(x - h, y, z);
  const gy = s(x, y + h, z) - s(x, y - h, z);
  const gz = s(x, y, z + h) - s(x, y, z - h);
  const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  return [gx / l, gy / l, gz / l];
}

export function mesh(shape: Shape, [lo, hi]: readonly [P, P], cell: number, thicker = 0): MeshData {
  const s: Shape = thicker ? (x, y, z) => shape(x, y, z) - thicker : shape;
  const n = [0, 1, 2].map((c) => Math.ceil((hi[c]! - lo[c]!) / cell / BLOCK) * BLOCK) as [number, number, number];
  const [nx, ny, nz] = n.map((v) => v + 1) as [number, number, number];
  const field = new Float32Array(nx * ny * nz).fill(NaN);
  const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  const active: [number, number, number][] = [];
  // Only look closely where the surface can be. Melted shapes report distances up to about 1.6 times too large.
  const reach = 0.5 * BLOCK * cell * Math.sqrt(3) * 1.7;
  for (let k = 0; k < n[2]; k += BLOCK)
    for (let j = 0; j < n[1]; j += BLOCK)
      for (let i = 0; i < n[0]; i += BLOCK) {
        const d = s(lo[0] + (i + BLOCK / 2) * cell, lo[1] + (j + BLOCK / 2) * cell, lo[2] + (k + BLOCK / 2) * cell);
        if (Math.abs(d) > reach) continue;
        active.push([i, j, k]);
        for (let c = k; c <= k + BLOCK; c++)
          for (let b = j; b <= j + BLOCK; b++)
            for (let a = i; a <= i + BLOCK; a++) {
              const q = at(a, b, c);
              if (Number.isNaN(field[q])) field[q] = s(lo[0] + a * cell, lo[1] + b * cell, lo[2] + c * cell);
            }
      }
  const point = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const EDGES = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]] as const;
  for (const [bi, bj, bk] of active)
    for (let k = bk; k < bk + BLOCK; k++)
      for (let j = bj; j < bj + BLOCK; j++)
        for (let i = bi; i < bi + BLOCK; i++) {
          const v = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => field[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!);
          let x = 0;
          let y = 0;
          let z = 0;
          let count = 0;
          for (const [a, b] of EDGES) {
            const va = v[a]!;
            const vb = v[b]!;
            if (va < 0 === vb < 0) continue;
            const t = va / (va - vb);
            x += (a & 1) + ((b & 1) - (a & 1)) * t;
            y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
            z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
            count++;
          }
          if (!count) continue;
          const p: [number, number, number] = [lo[0] + (i + x / count) * cell, lo[1] + (j + y / count) * cell, lo[2] + (k + z / count) * cell];
          for (let step = 0; step < 2; step++) {
            const d = Math.max(-cell / 2, Math.min(cell / 2, s(...p)));
            const g = slope(s, ...p);
            for (let c = 0; c < 3; c++) p[c]! -= d * g[c]!;
          }
          point[at(i, j, k)] = pos.length / 3;
          pos.push(...p);
        }
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (const [bi, bj, bk] of active)
    for (let k = Math.max(bk, 1); k < bk + BLOCK; k++)
      for (let j = Math.max(bj, 1); j < bj + BLOCK; j++)
        for (let i = Math.max(bi, 1); i < bi + BLOCK; i++) {
          const inside = field[at(i, j, k)]! < 0;
          const p = (a: number, b: number, c: number): number => point[at(i - a, j - b, k - c)]!;
          if (inside !== field[at(i + 1, j, k)]! < 0) quad(p(0, 1, 1), p(0, 0, 1), p(0, 0, 0), p(0, 1, 0), !inside);
          if (inside !== field[at(i, j + 1, k)]! < 0) quad(p(1, 0, 1), p(1, 0, 0), p(0, 0, 0), p(0, 0, 1), !inside);
          if (inside !== field[at(i, j, k + 1)]! < 0) quad(p(1, 1, 0), p(0, 1, 0), p(0, 0, 0), p(1, 0, 0), !inside);
        }
  const count = pos.length / 3;
  const normals = new Float32Array(pos.length);
  const light = new Float32Array(count);
  for (let v = 0; v < count; v++) {
    const [x, y, z] = [pos[3 * v]!, pos[3 * v + 1]!, pos[3 * v + 2]!];
    const g = slope(s, x, y, z);
    normals.set(g, 3 * v);
    let dark = 0;
    for (const [far, weight] of [[0.004, 0.3], [0.01, 0.3], [0.022, 0.25], [0.045, 0.15]] as const) {
      dark += weight * Math.max(0, 1 - Math.max(0, s(x + g[0] * far, y + g[1] * far, z + g[2] * far)) / far);
    }
    light[v] = 1 - dark;
  }
  return { positions: Float32Array.from(pos), normals, light, index: Uint32Array.from(index) };
}
