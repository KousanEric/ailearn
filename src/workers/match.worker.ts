// Lets stored brains fight in the physics, right now. Nothing is played back from a recording.
// A match can last a minute. So it is not calculated in one go: the page gets its pictures as soon as they are ready, and
// several rings take turns, so that nobody has to look at an empty one. The name of the worker says which event it is.
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import { type Arena, BATTLES, type Fight, isBattle } from '../sim/battles.ts';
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
  /** In every ring there is one match at a time. A new one takes the place of the old one, even if that is not over. */
  ring: number;
  /** Comes back with every answer, so the page can ignore answers it no longer needs. */
  ask: number;
  /** The one in place A, then the one in place B. */
  brains: [Brain, Brain];
  seed: number;
  /** A draw after so many seconds. */
  limit: number;
}
export type Answer =
  | { type: 'world'; info: ModelInfo; standing: Float32Array }
  /** The next pictures of a match, 30 a second. With the last of them comes the result. */
  | { type: 'part'; ring: number; ask: number; frames: Float32Array[]; result: Fight | null }
  | { type: 'error'; message: string };

/** Pictures that are calculated before the next ring gets its turn: a third of a second. */
const PART = 10;
/** So far ahead of the clock is enough. After that the computer has a rest. */
const AHEAD = 5; // s
interface Running {
  ask: number;
  play: Generator<Float32Array, Fight, void>;
  pictures: number;
  began: number;
}

const post = (m: Answer, transfer: Transferable[] = []): void => self.postMessage(m, { transfer });
const event = isBattle(self.name) ? self.name : 'duel';
const rings: Arena[] = [];
const running = new Map<number, Running>();
const engine = loadMujoco({ locateFile: () => wasmUrl });
const fail = (e: unknown): void => post({ type: 'error', message: String(e) });
engine
  .then((mj) => {
    const arena = (rings[0] = BATTLES[event].arena(mj));
    arena.sim.reset(1);
    post({ type: 'world', info: describeModel(mj, arena.sim.model), standing: arena.sim.qposCopy() });
  })
  .catch(fail);

/** Goes on with the match that needs it most, and then listens for new wishes before it does any more. */
const turn = new MessageChannel();
let busy = false;
turn.port1.onmessage = () => {
  try {
    let [ring, least] = [-1, Infinity];
    for (const [i, { pictures, began }] of running) {
      const ahead = pictures / 30 - (performance.now() - began) / 1000;
      if (ahead < least) [ring, least] = [i, ahead];
    }
    const now = running.get(ring);
    if (!now) return void (busy = false);
    if (least > AHEAD) return void setTimeout(next, 100);
    const frames: Float32Array[] = [];
    let result: Fight | null = null;
    while (frames.length < PART && !result) {
      const step = now.play.next();
      if (step.done) result = step.value;
      else frames.push(step.value);
    }
    now.pictures += frames.length;
    if (result) running.delete(ring);
    post({ type: 'part', ring, ask: now.ask, frames, result }, frames.map((f) => f.buffer as ArrayBuffer));
    next();
  } catch (e) {
    running.clear();
    busy = false;
    fail(e);
  }
};
const next = (): void => turn.port2.postMessage(null);

self.onmessage = (e: MessageEvent<Ask>): void => {
  const { ring, ask, brains, seed, limit } = e.data;
  const minds = brains.map((b) => new Policy(decodeFloats(b.params), { mean: decodeFloats(b.mean), scale: decodeFloats(b.scale) }, EVENTS[event].brain)) as [Policy, Policy];
  engine
    .then((mj) => {
      const arena = (rings[ring] ??= BATTLES[event].arena(mj));
      running.set(ring, { ask, play: arena.play(minds, seed, { limit, record: true }), pictures: 0, began: performance.now() });
      if (!busy) next();
      busy = true;
    })
    .catch(fail);
};
