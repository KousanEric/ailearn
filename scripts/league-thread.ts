// One of several threads that play the matches of a league. Every match only depends on the two brains and its seed, not on
// the matches before it, so it does not matter which thread plays it.
import { parentPort } from 'node:worker_threads';
import loadMujoco from '@mujoco/mujoco';
import { type Arena, BATTLES, type BattleId } from '../src/sim/battles.ts';
import { EVENTS } from '../src/sim/events.ts';
import { Policy } from '../src/sim/policy.ts';
import { type Played, playRoom } from '../src/train/league.ts';
import type { Fighter } from '../src/train/rollouts.ts';

export interface Order {
  id: number;
  event: BattleId;
  brains: readonly [Fighter, Fighter];
  seeds: number[];
  /** A draw after so many seconds. */
  limit: number;
}
export interface Delivery {
  id: number;
  matches: Played[];
}

const engine = loadMujoco();
let arena: Arena | null = null;
parentPort?.on('message', async ({ id, event, brains, seeds, limit }: Order) => {
  const mj = await engine;
  arena ??= BATTLES[event].arena(mj);
  const [a, b] = brains.map(({ params, norm }) => new Policy(params, norm, EVENTS[event].brain)) as [Policy, Policy];
  parentPort?.postMessage({ id, matches: playRoom(arena, ['a', 'b'], [a, b], seeds, limit).matches } satisfies Delivery);
});
