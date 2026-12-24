// Building blocks for bones: every shape is a function that says how far a point is from the surface
// (negative inside). Shapes can then be melted together softly, which is what makes bone look grown.
export type P = readonly [number, number, number];
export interface Shape {
  (x: number, y: number, z: number): number;
  /** A ball around the whole shape: middle x y z and radius. Far shapes can be skipped quickly. */
  around?: readonly [number, number, number, number];
}
/** Much faster than Math.hypot. */
const far = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);
const within = (s: (x: number, y: number, z: number) => number, x: number, y: number, z: number, r: number): Shape => Object.assign((a: number, b: number, c: number) => s(a, b, c), { around: [x, y, z, r] as const });
function ballAround(shapes: readonly Shape[]): Shape['around'] {
  const b = shapes.map((s) => s.around);
  if (b.some((x) => !x)) return undefined;
  const c = [0, 1, 2].map((i) => b.reduce((s, x) => s + x![i as 0]!, 0) / b.length) as [number, number, number];
  return [...c, Math.max(...b.map((x) => far(x![0] - c[0], x![1] - c[1], x![2] - c[2]) + x![3]))];
}

export const smooth = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** a without b, with a soft rim. */
export const carve = (a: number, b: number, k: number): number => -smooth(-a, b, k);
export const melt = (k: number, ...shapes: Shape[]): Shape => {
  const n = shapes.length;
  const balls = shapes.map((s) => s.around);
  const all: Shape = (x, y, z) => {
    let d = 1e9;
    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (b && far(x - b[0], y - b[1], z - b[2]) - b[3] > d + k) continue; // cannot change anything here
      const e = (shapes[i] as Shape)(x, y, z);
      d = k === 0 ? Math.min(d, e) : smooth(d, e, k);
    }
    return d;
  };
  all.around = ballAround(shapes);
  return all;
};
export const join = (...shapes: Shape[]): Shape => melt(0, ...shapes);
/** The same shape on both sides of the body. */
export const both = (s: Shape): Shape => {
  const two: Shape = (x, y, z) => s(x, Math.abs(y), z);
  if (s.around) two.around = [s.around[0], 0, s.around[2], s.around[3] + Math.abs(s.around[1])];
  return two;
};

export const ball = (c: P, r: number): Shape => within((x, y, z) => far(x - c[0], y - c[1], z - c[2]) - r, ...c, r);
export const egg = (c: P, r: P): Shape => {
  const smallest = Math.min(...r);
  return within((x, y, z) => {
    const a = (x - c[0]) / r[0];
    const b = (y - c[1]) / r[1];
    const d = (z - c[2]) / r[2];
    const k0 = far(a, b, d);
    const k1 = far(a / r[0], b / r[1], d / r[2]);
    return k1 < 1e-9 ? -smallest : (k0 * (k0 - 1)) / k1;
  }, ...c, Math.max(...r));
};
/** A rod between two points, thicker at one end. `flat` below 1 makes it taller than wide along z. */
export const rod = (a: P, b: P, ra: number, rb = ra, flat = 1): Shape => {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = (b[2] - a[2]) * flat;
  const uu = ux * ux + uy * uy + uz * uz;
  return within((x, y, z) => {
    const px = x - a[0];
    const py = y - a[1];
    const pz = (z - a[2]) * flat;
    const t = Math.max(0, Math.min(1, (px * ux + py * uy + pz * uz) / uu));
    return far(px - t * ux, py - t * uy, pz - t * uz) - (ra + (rb - ra) * t);
  }, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, far(ux, uy, b[2] - a[2]) / 2 + Math.max(ra, rb) / flat);
};
/** A rod through several points; every point has its own thickness. */
export const path = (points: readonly (readonly [number, number, number, number])[], flat = 1): Shape => {
  const rods = points.slice(1).map((b, i) => {
    const a = points[i]!;
    return rod([a[0], a[1], a[2]], [b[0], b[1], b[2]], a[3], b[3], flat);
  });
  return join(...rods);
};
/** The same, but rounded off where the pieces meet: a smooth curve through the points. */
export const curve = (points: readonly (readonly [number, number, number, number])[], pieces = 5, flat = 1): Shape => {
  const out: [number, number, number, number][] = [];
  const at = (i: number): readonly number[] => points[Math.max(0, Math.min(points.length - 1, i))]!;
  for (let i = 0; i < points.length - 1; i++) {
    for (let k = 0; k < pieces; k++) {
      const t = k / pieces;
      out.push([0, 1, 2, 3].map((c) => {
        const [p0, p1, p2, p3] = [at(i - 1)[c]!, at(i)[c]!, at(i + 1)[c]!, at(i + 2)[c]!];
        return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
      }) as [number, number, number, number]);
    }
  }
  out.push([...at(points.length - 1)] as [number, number, number, number]);
  return path(out, flat);
};
/** A thin plate with three corners. */
export const plate = (a: P, b: P, c: P, thickness: number): Shape => {
  const sub = (p: P, q: P): P => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const dot = (p: P, q: P): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cross = (p: P, q: P): P => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const ba = sub(b, a);
  const cb = sub(c, b);
  const ac = sub(a, c);
  const n = cross(ba, ac);
  const sides = [cross(ba, n), cross(cb, n), cross(ac, n)] as const;
  const edge = (e: P, p: P): number => {
    const t = Math.max(0, Math.min(1, dot(e, p) / dot(e, e)));
    return (e[0] * t - p[0]) ** 2 + (e[1] * t - p[1]) ** 2 + (e[2] * t - p[2]) ** 2;
  };
  const mid = [0, 1, 2].map((i) => (a[i]! + b[i]! + c[i]!) / 3) as [number, number, number];
  return within((x, y, z) => {
    const p: P = [x, y, z];
    const pa = sub(p, a);
    const pb = sub(p, b);
    const pc = sub(p, c);
    const outside = Math.sign(dot(sides[0], pa)) + Math.sign(dot(sides[1], pb)) + Math.sign(dot(sides[2], pc)) < 2;
    const d2 = outside ? Math.min(edge(ba, pa), edge(cb, pb), edge(ac, pc)) : dot(n, pa) ** 2 / dot(n, n);
    return Math.sqrt(d2) - thickness;
  }, ...mid, Math.max(...[a, b, c].map((q) => far(q[0] - mid[0], q[1] - mid[1], q[2] - mid[2]))) + thickness);
};
/** A short upright drum with rounded edges. */
export const drum = (c: P, radius: number, half: number, round: number): Shape => within((x, y, z) => {
  const a = far(x - c[0], y - c[1], 0) - radius + round;
  const b = Math.abs(z - c[2]) - half + round;
  return Math.min(Math.max(a, b), 0) + far(Math.max(a, 0), Math.max(b, 0), 0) - round;
}, ...c, far(radius, half, 0));
