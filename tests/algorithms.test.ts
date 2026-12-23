import { describe, expect, it } from 'vitest';
import { Rng, exp, ln } from '../src/sim/det.ts';
import { OBS_SIZE } from '../src/sim/policy.ts';
import { newNotebook, writeDown } from '../src/train/algorithms/notebook.ts';
import { credit } from '../src/train/algorithms/onPolicy.ts';
import { MOVES, type Trace } from '../src/train/explore.ts';
import { Net } from '../src/train/nn.ts';

const random = (n: number, seed: number, reach = 1): Float64Array => {
  const rng = new Rng(seed);
  return Float64Array.from({ length: n }, () => rng.range(-reach, reach));
};

describe('own exp and ln', () => {
  it('agree with the built-in ones', () => {
    for (const x of [-30, -3.3, -1e-9, 0, 0.5, 1, 7.7, 40]) expect(exp(x) / Math.exp(x)).toBeCloseTo(1, 13);
    for (const x of [1e-9, 0.3, 1, 1.5, 2, 1000, 1e12]) expect(ln(x)).toBeCloseTo(Math.log(x), 12);
    expect(exp(-800)).toBe(0);
    expect(ln(0)).toBe(-Infinity);
  });
});

describe('Net', () => {
  for (const squash of ['tanh', 'relu'] as const) {
    it(`${squash}: knows which way every weight and input should move`, () => {
      const sizes = [5, 7, 6, 3];
      const n = 6; // not a multiple of four on purpose
      const x = random(5 * n, 1);
      const want = random(3 * n, 2);
      const net = new Net(sizes, squash, random(Net.count(sizes), 3, 0.8));
      const loss = (): number => net.forward(x, n).subarray(0, 3 * n).reduce((s, y, i) => s + 0.5 * (y - want[i]!) ** 2, 0);
      const slopes = (): Float64Array => Float64Array.from(net.forward(x, n).subarray(0, 3 * n), (y, i) => y - want[i]!);
      net.backward(slopes(), n);
      const byWeight = Float64Array.from(net.grads);
      const byInput = Float64Array.from(net.backward(slopes(), n, true));
      const h = 1e-5;
      const measured = (a: Float64Array, i: number): number => {
        const old = a[i]!;
        a[i] = old + h;
        const up = loss();
        a[i] = old - h;
        const down = loss();
        a[i] = old;
        return (up - down) / (2 * h);
      };
      // The tanh used here is an approximation (error below 1e-4), so its slope is not exact either.
      for (let i = 0; i < byWeight.length; i += 3) expect(byWeight[i]).toBeCloseTo(measured(net.params, i), 3);
      for (let i = 0; i < x.length; i++) expect(byInput[i]).toBeCloseTo(measured(x, i), 3);
    });
  }
});

const attempt = (rewards: number[], failed = false): Trace => ({
  obs: new Float32Array((rewards.length + 1) * OBS_SIZE),
  actions: new Float32Array(rewards.length * MOVES),
  rewards: Float32Array.from(rewards),
  failed,
});

describe('who gets the credit', () => {
  it('GRPO compares only tries from the same start', () => {
    // First start is easy (everybody scores high), second is hard. The best of the hard one still gets praise.
    const easy = [10, 10, 10, 10, 10, 10, 10, 12].map((x) => attempt([x]));
    const hard = [1, 1, 1, 1, 1, 1, 1, 3].map((x) => attempt([x]));
    const { credit: c } = credit('grpo', [...easy, ...hard], null);
    expect(c[15]).toBeCloseTo(c[7]!, 4);
    expect(c[15]).toBeGreaterThan(0);
    expect(c[0]).toBeLessThan(0);
  });
  it('REINFORCE praises what came before the reward, and later movements get none of it', () => {
    const { credit: c } = credit('reinforce', [attempt([0, 0, 1, 0, 0])], null);
    expect(c[2]).toBeGreaterThan(c[0]!);
    expect(c[0]).toBeGreaterThan(c[3]!);
  });
  it('PPO praises what beats the prediction, and expects nothing after a fall', () => {
    const predictions = Float64Array.of(1, 1, 1, 9);
    const fell = credit('ppo', [attempt([0, 0, 0], true)], predictions).targets;
    const ranOutOfTime = credit('ppo', [attempt([0, 0, 0], false)], predictions).targets;
    expect(fell[2]).toBeCloseTo(0);
    expect(ranOutOfTime[2]).toBeCloseTo(0.99 * 9);
  });
});

describe('the notebook', () => {
  it('overwrites the oldest pages and never continues one attempt with another', () => {
    const book = newNotebook(10);
    for (const [length, failed] of [[3, true], [4, false], [3, true]] as const) writeDown(book, attempt(new Array<number>(length).fill(1), failed));
    expect(book.used).toBe(10);
    // 13 pages were written into 10: the last three replaced the first three.
    expect([...book.marks]).toEqual([0, 1, 2, 2, 0, 0, 0, 0, 2, 0]);
    // Every moment that did not end in a fall is followed by a real next page.
    for (let i = 0; i < 10; i++) if (book.marks[i] === 0) expect((i + 1) % 10).not.toBe(book.next);
  });
});
