// Lets two stored brains fight in the physics, right now. Nothing is played back from a recording.
// The name of the worker says which event it is.
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import { BATTLES, type Fight, isBattle } from '../sim/battles.ts';
import { EVENTS } from '../sim/events.ts';
import { type ModelInfo, describeModel } from '../sim/modelInfo.ts';
import { Policy } from '../sim/policy.ts';
import { decodeFloats } from '../train/exported.ts';

/** A stored brain, as the trainer wrote it. */
export interface Brain {
  generation: number;
  params: string;
  mean: string;
  scale: string;
}
export interface Ask {
  /** Comes back with the answer, so the page can ignore answers it no longer needs. */
  ask: number;
  /** The one in place A, then the one in place B. */
  brains: [Brain, Brain];
  seed: number;
  /** A draw after so many seconds. */
  limit: number;
}
export type Answer = { type: 'world'; info: ModelInfo; standing: Float32Array } | { type: 'match'; ask: number; match: Fight } | { type: 'error'; message: string };

const post = (m: Answer, transfer: Transferable[] = []): void => self.postMessage(m, { transfer });
const event = isBattle(self.name) ? self.name : 'duel';
const ready = loadMujoco({ locateFile: () => wasmUrl }).then((mj) => {
  const arena = BATTLES[event].arena(mj);
  arena.sim.reset(1);
  post({ type: 'world', info: describeModel(mj, arena.sim.model), standing: arena.sim.qposCopy() });
  return arena;
});
const fail = (e: unknown): void => post({ type: 'error', message: String(e) });
ready.catch(fail);

self.onmessage = (e: MessageEvent<Ask>): void => {
  const { ask, brains, seed, limit } = e.data;
  const minds = brains.map((b) => new Policy(decodeFloats(b.params), { mean: decodeFloats(b.mean), scale: decodeFloats(b.scale) }, EVENTS[event].brain)) as [Policy, Policy];
  ready
    .then((arena) => {
      const match = arena.match(minds, seed, { limit, record: true });
      post({ type: 'match', ask, match }, match.frames.map((f) => f.buffer as ArrayBuffer));
    })
    .catch(fail);
};
