// One of several workers that let AIs try. Each has its own copy of the physics engine.
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import { type Job, type JobResult, RolloutWorker } from '../train/rollouts.ts';

export type FromRollout = { result: JobResult } | { error: string };

const ready = loadMujoco({ locateFile: () => wasmUrl }).then((mj) => new RolloutWorker(mj));
ready.catch(() => {}); // reported by the first job

self.onmessage = async (e: MessageEvent<Job>): Promise<void> => {
  try {
    const result = (await ready).run(e.data);
    self.postMessage({ result } satisfies FromRollout, { transfer: result.obsStats.map((s) => s.buffer as ArrayBuffer) });
  } catch (err) {
    self.postMessage({ error: String(err) } satisfies FromRollout);
  }
};
