// The pages calculate several matches at the same time, a little of each in turn. That must not change any of them.
import loadMujoco, { type MjData } from '@mujoco/mujoco';
import { describe, expect, test } from 'vitest';
import { BATTLES, BATTLE_IDS, type Fight } from '../src/sim/battles.ts';
import { Rng } from '../src/sim/det.ts';
import { EVENTS } from '../src/sim/events.ts';
import { Policy, initialParams, neutralNorm } from '../src/sim/policy.ts';

describe.each(BATTLE_IDS)('%s: matches that take turns', async (event) => {
  const mj = await loadMujoco();
  const shape = EVENTS[event].brain;
  const brain = (seed: number): Policy => new Policy(initialParams(new Rng(seed), shape), neutralNorm(shape.obs), shape);
  const two = (seed: number): [Policy, Policy] => [brain(seed), brain(seed + 1)];
  const arena = () => BATTLES[event].arena(mj);
  /** Kept until the end, so that the memory they need is really used. */
  const arenas: unknown[] = [];

  test('every match is the same as when it is calculated alone, even if the engine needs more memory in between', () => {
    const alone = [11, 12].map((seed) => arena().match(two(seed), seed, { record: true }));
    const rings = [11, 12].map((seed) => ({ play: arena().play(two(seed), seed, { record: true }), frames: [] as Float32Array[], result: null as Fight | null }));
    const first = arena();
    const memory = (): number => ((first.sim as unknown as { data: MjData }).data.qpos as Float64Array).buffer.byteLength;
    let [turns, grown] = [0, 0];
    while (rings.some((r) => !r.result)) {
      for (const r of rings) {
        for (let i = 0; i < 3 && !r.result; i++) {
          const next = r.play.next();
          if (next.done) r.result = next.value;
          else r.frames.push(next.value);
        }
      }
      if (++turns === 2) for (const before = memory(); memory() === before && grown < 400; ) grown = arenas.push(arena());
    }
    expect(grown).toBeGreaterThan(0);
    expect(grown).toBeLessThan(400); // the memory really has grown in the middle of both matches
    rings.forEach((r, i) => {
      expect(r.frames.length).toBeGreaterThan(12);
      expect({ ...r.result, frames: r.frames }).toEqual(alone[i]);
    });
  });

  test('without pictures there is nothing to wait for: the result comes at once, and it is the same', () => {
    const seen = arena().match(two(11), 11, { record: true });
    const next = arena().play(two(11), 11).next();
    expect(next.done).toBe(true);
    const { winner, seconds, losses, how } = next.value as Fight;
    expect({ winner, seconds, losses, how }).toEqual({ winner: seen.winner, seconds: seen.seconds, losses: seen.losses, how: seen.how });
    expect(seen.frames.length).toBe(Math.floor(seen.seconds * 30 + 1e-6) + 1);
  });
});
