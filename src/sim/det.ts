// Deterministic maths for the simulation.
//
// "Same checkpoint + same seed = same result" must hold in every browser.
// Math.random cannot be seeded, and Math.tanh / log / cos may differ in the last
// bits between browsers. Only + - * / and Math.sqrt are exactly specified by
// IEEE 754, so everything here is built from those.

/** Seeded random numbers (sfc32, seeded through splitmix32). */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number) {
    let s = seed >>> 0;
    const next = (): number => {
      s = (s + 0x9e3779b9) >>> 0;
      let t = s ^ (s >>> 16);
      t = Math.imul(t, 0x21f0aaad);
      t ^= t >>> 15;
      t = Math.imul(t, 0x735a2d97);
      return (t ^ (t >>> 15)) >>> 0;
    };
    this.a = next();
    this.b = next();
    this.c = next();
    this.d = next();
    for (let i = 0; i < 12; i++) this.uint32();
  }

  uint32(): number {
    const t = (((this.a + this.b) >>> 0) + this.d) >>> 0;
    this.d = (this.d + 1) >>> 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) >>> 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) >>> 0;
    return t;
  }

  /** Uniform in [0, 1). */
  uniform(): number {
    return this.uint32() / 4294967296;
  }

  /** Uniform in [lo, hi). */
  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.uniform();
  }
}

/** sin and cos by Taylor series. Accurate to double precision for |x| <= 1, and useless far beyond: use `onCircle` there. */
export function sinCos(x: number): [sin: number, cos: number] {
  if (!(Math.abs(x) <= 1)) throw new Error(`sinCos only works up to 1, not ${x}`);
  const x2 = x * x;
  let sin = 0;
  let cos = 0;
  for (let k = 11; k >= 0; k--) {
    sin = 1 - (x2 / ((2 * k + 2) * (2 * k + 3))) * sin;
    cos = 1 - (x2 / ((2 * k + 1) * (2 * k + 2))) * cos;
  }
  return [x * sin, cos];
}

/** sin and cos after so many full turns, for any number of turns. */
export function onCircle(turns: number): [sin: number, cos: number] {
  const quarters = Math.round(4 * turns);
  const [s, c] = sinCos((turns - quarters / 4) * 2 * Math.PI); // at most an eighth of a turn
  const q = ((quarters % 4) + 4) % 4;
  return q === 0 ? [s, c] : q === 1 ? [c, -s] : q === 2 ? [-s, -c] : [-c, s];
}

/** tanh from its continued fraction, clipped where it reaches 1. Error below 1e-4. */
export function tanh(x: number): number {
  if (x > 4.97) return 1;
  if (x < -4.97) return -1;
  const s = x * x;
  return (x * (135135 + s * (17325 + s * (378 + s)))) / (135135 + s * (62370 + s * (3150 + 28 * s)));
}

const LN2 = 0.6931471805599453;

/** e to the power x, by halving x until a short series is exact enough. */
export function exp(x: number): number {
  if (!(x > -700)) return x !== x ? x : 0;
  if (x > 700) return Infinity;
  const k = Math.round(x / LN2);
  const r = x - k * LN2;
  let s = 1;
  for (let i = 13; i >= 1; i--) s = 1 + (r / i) * s;
  for (let i = 0; i < Math.abs(k); i++) s = k > 0 ? s * 2 : s / 2;
  return s;
}

/** Natural logarithm: count the doublings, then a short series for the rest. */
export function ln(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN;
  if (x === Infinity) return x;
  let k = 0;
  while (x > 1.4142135623730951) {
    x /= 2;
    k++;
  }
  while (x < 0.7071067811865476) {
    x *= 2;
    k--;
  }
  const z = (x - 1) / (x + 1);
  const z2 = z * z;
  let s = 0;
  for (let i = 21; i >= 1; i -= 2) s = 1 / i + z2 * s;
  return 2 * z * s + k * LN2;
}

/** Bell-curve noise: the sum of 12 uniform numbers has mean 6 and variance 1. No log or cos needed. */
export function fillNoise(out: Float64Array, rng: Rng): void {
  for (let i = 0; i < out.length; i++) {
    let s = -6;
    for (let k = 0; k < 12; k++) s += rng.uniform();
    out[i] = s;
  }
}

/** Mix several numbers into one 32-bit seed. */
export function mixSeed(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    h = Math.imul(h ^ (p >>> 0), 0x9e3779b1);
    h ^= h >>> 15;
    h = Math.imul(h, 0x85ebca77);
    h ^= h >>> 13;
  }
  return h >>> 0;
}
