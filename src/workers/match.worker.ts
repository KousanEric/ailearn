// Lets two stored brains fight in the physics, right now. Nothing is played back from a recording.
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import { DUEL_BRAIN, Duels, type Match } from '../sim/duelAttempt.ts';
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
}
export type Answer = { type: 'world'; info: ModelInfo; standing: Float32Array } | { type: 'match'; ask: number; match: Match } | { type: 'error'; message: string };

const post = (m: Answer, transfer: Transferable[] = []): void => self.postMessage(m, { transfer });
const ready = loadMujoco({ locateFile: () => wasmUrl }).then((mj) => {
  const duels = new Duels(mj);
  duels.sim.reset(1);
  post({ type: 'world', info: describeModel(mj, duels.sim.model), standing: duels.sim.qposCopy() });
  return duels;
});
const fail = (e: unknown): void => post({ type: 'error', message: String(e) });
ready.catch(fail);

self.onmessage = (e: MessageEvent<Ask>): void => {
  const { ask, brains, seed } = e.data;
  const minds = brains.map((b) => new Policy(decodeFloats(b.params), { mean: decodeFloats(b.mean), scale: decodeFloats(b.scale) }, DUEL_BRAIN)) as [Policy, Policy];
  ready
    .then((duels) => {
      const match = duels.match(minds, seed, true);
      post({ type: 'match', ask, match }, match.frames.map((f) => f.buffer as ArrayBuffer));
    })
    .catch(fail);
};
