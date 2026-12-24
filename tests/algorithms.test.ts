import { describe, expect, it } from 'vitest';
import { TASKS } from '../src/train/config.ts';
import { Rng, exp, ln } from '../src/sim/det.ts';
import { OBS_SIZE, SITTING_BRAIN } from '../src/sim/policy.ts';
import { newNotebook, writeDown } from '../src/train/algorithms/book.ts';
import { GRPO, PPO, judge } from '../src/train/algorithms/twins.ts';
import type { Trace } from '../src/train/explore.ts';
import { Net, clearDesk } from '../src/train/nn.ts';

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
      const h = 4e-3; // the kernel counts with about 7 digits, so the nudge must not be too small
      const measured = (a: Float64Array, i: number): number => {
        const old = a[i]!;
        a[i] = old + h;
        const up = loss();
        a[i] = old - h;
        const down = loss();
        a[i] = old;
        return (up - down) / (2 * h);
      };
      for (let i = 0; i < byWeight.length; i += 3) expect(byWeight[i]).toBeCloseTo(measured(net.params, i), 2);
      for (let i = 0; i < x.length; i++) expect(byInput[i]).toBeCloseTo(measured(x, i), 2);
    });
  }
});

describe('the shared desk', () => {
  it('refuses networks from before it was cleared, instead of mixing up their numbers', () => {
    const old = new Net([2, 2], 'tanh', random(6, 1));
    clearDesk();
    expect(() => old.forward(random(2, 1), 1)).toThrow('cleared');
  });
  it('keeps the numbers of many networks apart, also when memory has to grow', () => {
    clearDesk();
    const x = random(38 * 5000, 7);
    const nets = Array.from({ length: 6 }, (_, k) => new Net([38, 64, 64, 1], 'relu', random(Net.count([38, 64, 64, 1]), k)));
    const small = nets.map((n) => n.forward(x, 3)[1]);
    for (const n of nets) n.forward(x, 5000);
    expect(nets.map((n) => n.latest[1])).toEqual(small);
  });
});

const attempt = (rewards: number[], failed = false): Trace => ({
  obs: new Float32Array((rewards.length + 1) * OBS_SIZE),
  actions: new Float32Array(rewards.length * SITTING_BRAIN.moves),
  rewards: Float32Array.from(rewards),
  failed,
});

describe('the twins', () => {
  it('GRPO compares only tries from the same start', () => {
    // First start is easy (everybody scores high), second is hard. The best of the hard one still gets praise.
    const easy = [10, 10, 10, 10, 10, 10, 10, 12].map((x) => attempt([x]));
    const hard = [1, 1, 1, 1, 1, 1, 1, 3].map((x) => attempt([x]));
    const { praise: c } = judge('grpo', [...easy, ...hard], null);
    expect(c[15]).toBeCloseTo(c[7]!, 4);
    expect(c[15]).toBeGreaterThan(0);
    expect(c[0]).toBeLessThan(0);
  });
  it('practise in exactly the same way: only the judging is different', () => {
    expect(PPO.plan(PPO.start(3), 3, TASKS.chair[1])).toEqual(GRPO.plan(GRPO.start(3), 3, TASKS.chair[1]));
  });
  it('PPO praises what beats the prediction, and expects nothing after a fall', () => {
    const predictions = Float64Array.of(1, 1, 1, 9);
    const fell = judge('ppo', [attempt([0, 0, 0], true)], predictions).targets;
    const ranOutOfTime = judge('ppo', [attempt([0, 0, 0], false)], predictions).targets;
    expect(fell[2]).toBeCloseTo(0);
    expect(ranOutOfTime[2]).toBeCloseTo(0.99 * 9);
  });
});

describe('the notebook', () => {
  it('overwrites the oldest pages and never continues one attempt with another', () => {
    const book = newNotebook(10, SITTING_BRAIN);
    for (const [length, failed] of [[3, true], [4, false], [3, true]] as const) writeDown(book, attempt(new Array<number>(length).fill(1), failed));
    expect(book.used).toBe(10);
    // 13 pages were written into 10: the last three replaced the first three.
    expect([...book.marks]).toEqual([0, 1, 2, 2, 0, 0, 0, 0, 2, 0]);
    // Every moment that did not end in a fall is followed by a real next page.
    for (let i = 0; i < 10; i++) if (book.marks[i] === 0) expect((i + 1) % 10).not.toBe(book.next);
  });
});
