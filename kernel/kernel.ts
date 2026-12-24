// The heavy arithmetic of the neural networks, compiled to WebAssembly:  npm run kernel
// Written in AssemblyScript. It does the same sums as plain JavaScript would, but for 8 rows side by side
// (two vectors of 4 numbers), so learning is several times faster. Only exact operations are used
// (no "relaxed" ones), so every browser gets the same numbers.
//
// Numbers of a layer lie in blocks of 8 rows: block, then unit, then row.

const VEC: usize = 16;
const ROWS: usize = 32; // bytes for 8 rows

/** 0: leave it, 1: tanh (the same fraction as src/sim/det.ts), 2: nothing below zero. */
@inline function squashed(x: v128, squash: i32): v128 {
  if (squash == 2) return f32x4.max(x, f32x4.splat(0));
  if (squash == 0) return x;
  x = f32x4.min(f32x4.max(x, f32x4.splat(-4.97)), f32x4.splat(4.97));
  const s = f32x4.mul(x, x);
  const top = f32x4.add(f32x4.splat(135135), f32x4.mul(s, f32x4.add(f32x4.splat(17325), f32x4.mul(s, f32x4.add(f32x4.splat(378), s)))));
  const low = f32x4.add(f32x4.splat(135135), f32x4.mul(s, f32x4.add(f32x4.splat(62370), f32x4.mul(s, f32x4.add(f32x4.splat(3150), f32x4.mul(f32x4.splat(28), s))))));
  return f32x4.div(f32x4.mul(x, top), low);
}
@inline function sum4(v: v128): f32 {
  return f32x4.extract_lane(v, 0) + f32x4.extract_lane(v, 1) + (f32x4.extract_lane(v, 2) + f32x4.extract_lane(v, 3));
}

/** Weighted sums of all inputs, plus the bias, then squashed. Weights: output by output, the bias last. */
export function forward(w: usize, from: usize, to: usize, blocks: i32, inputs: i32, outputs: i32, squash: i32): void {
  const line: usize = ((inputs as usize) + 1) << 2;
  for (let b = 0; b < blocks; b++) {
    const start = from + (b as usize) * (inputs as usize) * ROWS;
    const end = start + (inputs as usize) * ROWS;
    let out = to + (b as usize) * (outputs as usize) * ROWS;
    let o = 0;
    for (; o + 4 <= outputs; o += 4, out += 4 * ROWS) {
      let p0 = w + (o as usize) * line;
      const bias = p0 + line - 4;
      let a0 = v128.load32_splat(bias);
      let a1 = v128.load32_splat(bias + line);
      let a2 = v128.load32_splat(bias + 2 * line);
      let a3 = v128.load32_splat(bias + 3 * line);
      let c0 = a0;
      let c1 = a1;
      let c2 = a2;
      let c3 = a3;
      for (let v = start; v < end; v += ROWS, p0 += 4) {
        const lo = v128.load(v);
        const hi = v128.load(v, VEC);
        const w0 = v128.load32_splat(p0);
        const w1 = v128.load32_splat(p0 + line);
        const w2 = v128.load32_splat(p0 + 2 * line);
        const w3 = v128.load32_splat(p0 + 3 * line);
        a0 = f32x4.add(a0, f32x4.mul(w0, lo));
        c0 = f32x4.add(c0, f32x4.mul(w0, hi));
        a1 = f32x4.add(a1, f32x4.mul(w1, lo));
        c1 = f32x4.add(c1, f32x4.mul(w1, hi));
        a2 = f32x4.add(a2, f32x4.mul(w2, lo));
        c2 = f32x4.add(c2, f32x4.mul(w2, hi));
        a3 = f32x4.add(a3, f32x4.mul(w3, lo));
        c3 = f32x4.add(c3, f32x4.mul(w3, hi));
      }
      v128.store(out, squashed(a0, squash));
      v128.store(out, squashed(c0, squash), 16);
      v128.store(out, squashed(a1, squash), 32);
      v128.store(out, squashed(c1, squash), 48);
      v128.store(out, squashed(a2, squash), 64);
      v128.store(out, squashed(c2, squash), 80);
      v128.store(out, squashed(a3, squash), 96);
      v128.store(out, squashed(c3, squash), 112);
    }
    for (; o < outputs; o++, out += ROWS) {
      let p0 = w + (o as usize) * line;
      let a0 = v128.load32_splat(p0 + line - 4);
      let c0 = a0;
      for (let v = start; v < end; v += ROWS, p0 += 4) {
        const w0 = v128.load32_splat(p0);
        a0 = f32x4.add(a0, f32x4.mul(w0, v128.load(v)));
        c0 = f32x4.add(c0, f32x4.mul(w0, v128.load(v, VEC)));
      }
      v128.store(out, squashed(a0, squash));
      v128.store(out, squashed(c0, squash), 16);
    }
  }
}

/** How the loss changes with every weight: error of the output times the input, added up over all rows. */
export function slopes(g: usize, from: usize, err: usize, blocks: i32, inputs: i32, outputs: i32): void {
  const line: usize = ((inputs as usize) + 1) << 2;
  const nextFrom = (inputs as usize) * ROWS;
  const nextErr = (outputs as usize) * ROWS;
  const zero = f32x4.splat(0);
  let o = 0;
  for (; o + 4 <= outputs; o += 4) {
    const e0 = err + (o as usize) * ROWS;
    const at = g + (o as usize) * line;
    for (let i = 0; i <= inputs; i++) {
      let s0 = zero;
      let s1 = zero;
      let s2 = zero;
      let s3 = zero;
      let e = e0;
      if (i < inputs) {
        let v = from + (i as usize) * ROWS;
        for (let b = 0; b < blocks; b++, v += nextFrom, e += nextErr) {
          const lo = v128.load(v);
          const hi = v128.load(v, VEC);
          s0 = f32x4.add(s0, f32x4.add(f32x4.mul(lo, v128.load(e)), f32x4.mul(hi, v128.load(e, 16))));
          s1 = f32x4.add(s1, f32x4.add(f32x4.mul(lo, v128.load(e, 32)), f32x4.mul(hi, v128.load(e, 48))));
          s2 = f32x4.add(s2, f32x4.add(f32x4.mul(lo, v128.load(e, 64)), f32x4.mul(hi, v128.load(e, 80))));
          s3 = f32x4.add(s3, f32x4.add(f32x4.mul(lo, v128.load(e, 96)), f32x4.mul(hi, v128.load(e, 112))));
        }
      } else {
        for (let b = 0; b < blocks; b++, e += nextErr) {
          s0 = f32x4.add(s0, f32x4.add(v128.load(e), v128.load(e, 16)));
          s1 = f32x4.add(s1, f32x4.add(v128.load(e, 32), v128.load(e, 48)));
          s2 = f32x4.add(s2, f32x4.add(v128.load(e, 64), v128.load(e, 80)));
          s3 = f32x4.add(s3, f32x4.add(v128.load(e, 96), v128.load(e, 112)));
        }
      }
      const to = at + ((i as usize) << 2);
      store<f32>(to, sum4(s0));
      store<f32>(to + line, sum4(s1));
      store<f32>(to + 2 * line, sum4(s2));
      store<f32>(to + 3 * line, sum4(s3));
    }
  }
  for (; o < outputs; o++) {
    const e0 = err + (o as usize) * ROWS;
    const at = g + (o as usize) * line;
    for (let i = 0; i <= inputs; i++) {
      let s0 = zero;
      let e = e0;
      let v = from + (i as usize) * ROWS;
      for (let b = 0; b < blocks; b++, v += nextFrom, e += nextErr) {
        if (i < inputs) s0 = f32x4.add(s0, f32x4.add(f32x4.mul(v128.load(v), v128.load(e)), f32x4.mul(v128.load(v, VEC), v128.load(e, 16))));
        else s0 = f32x4.add(s0, f32x4.add(v128.load(e), v128.load(e, 16)));
      }
      store<f32>(at + ((i as usize) << 2), sum4(s0));
    }
  }
}

/** Multiply by the slope of the squashing function, which can be read off its result. */
@inline function sloped(x: v128, value: v128, squash: i32): v128 {
  if (squash == 1) return f32x4.mul(x, f32x4.sub(f32x4.splat(1), f32x4.mul(value, value)));
  if (squash == 2) return v128.and(x, f32x4.gt(value, f32x4.splat(0)));
  return x;
}

/** Hand the errors of the outputs back to the inputs. `squash` belongs to the layer below. */
export function handBack(w: usize, from: usize, err: usize, back: usize, blocks: i32, inputs: i32, outputs: i32, squash: i32): void {
  const line: usize = ((inputs as usize) + 1) << 2;
  const zero = f32x4.splat(0);
  for (let b = 0; b < blocks; b++) {
    const e0 = err + (b as usize) * (outputs as usize) * ROWS;
    const eEnd = e0 + (outputs as usize) * ROWS;
    let v = from + (b as usize) * (inputs as usize) * ROWS;
    let to = back + (b as usize) * (inputs as usize) * ROWS;
    let i = 0;
    for (; i + 4 <= inputs; i += 4, v += 4 * ROWS, to += 4 * ROWS) {
      let a0 = zero;
      let a1 = zero;
      let a2 = zero;
      let a3 = zero;
      let c0 = zero;
      let c1 = zero;
      let c2 = zero;
      let c3 = zero;
      let p = w + ((i as usize) << 2);
      for (let e = e0; e < eEnd; e += ROWS, p += line) {
        const lo = v128.load(e);
        const hi = v128.load(e, VEC);
        const w0 = v128.load32_splat(p);
        const w1 = v128.load32_splat(p, 4);
        const w2 = v128.load32_splat(p, 8);
        const w3 = v128.load32_splat(p, 12);
        a0 = f32x4.add(a0, f32x4.mul(w0, lo));
        c0 = f32x4.add(c0, f32x4.mul(w0, hi));
        a1 = f32x4.add(a1, f32x4.mul(w1, lo));
        c1 = f32x4.add(c1, f32x4.mul(w1, hi));
        a2 = f32x4.add(a2, f32x4.mul(w2, lo));
        c2 = f32x4.add(c2, f32x4.mul(w2, hi));
        a3 = f32x4.add(a3, f32x4.mul(w3, lo));
        c3 = f32x4.add(c3, f32x4.mul(w3, hi));
      }
      v128.store(to, sloped(a0, v128.load(v), squash));
      v128.store(to, sloped(c0, v128.load(v, 16), squash), 16);
      v128.store(to, sloped(a1, v128.load(v, 32), squash), 32);
      v128.store(to, sloped(c1, v128.load(v, 48), squash), 48);
      v128.store(to, sloped(a2, v128.load(v, 64), squash), 64);
      v128.store(to, sloped(c2, v128.load(v, 80), squash), 80);
      v128.store(to, sloped(a3, v128.load(v, 96), squash), 96);
      v128.store(to, sloped(c3, v128.load(v, 112), squash), 112);
    }
    for (; i < inputs; i++, v += ROWS, to += ROWS) {
      let a0 = zero;
      let c0 = zero;
      let p = w + ((i as usize) << 2);
      for (let e = e0; e < eEnd; e += ROWS, p += line) {
        const w0 = v128.load32_splat(p);
        a0 = f32x4.add(a0, f32x4.mul(w0, v128.load(e)));
        c0 = f32x4.add(c0, f32x4.mul(w0, v128.load(e, VEC)));
      }
      v128.store(to, sloped(a0, v128.load(v), squash));
      v128.store(to, sloped(c0, v128.load(v, 16), squash), 16);
    }
  }
}
