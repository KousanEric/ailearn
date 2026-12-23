// Runs stored brains again in the physics. Nothing is played back from a recording.
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import type { AttemptResult } from '../sim/chairAttempt.ts';
import { type ModelInfo, describeModel } from '../sim/modelInfo.ts';
import { TEST_SEEDS } from '../train/es.ts';
import { type ExportedCheckpoint, type ExportedRun, decodeFloats } from '../train/exported.ts';
import { RolloutWorker } from '../train/rollouts.ts';

/** `ask` comes back with the answer, so the page can ignore answers it no longer needs. */
export type ToReplay = { type: 'show' | 'retest'; ask: number; config: ExportedRun['config']; checkpoint: ExportedCheckpoint; seed: number };
export type FromReplay =
  | { type: 'ready'; info: ModelInfo; sitting: Float32Array }
  | { type: 'attempt'; ask: number; result: AttemptResult }
  | { type: 'retested'; ask: number; seconds: number[]; passed: number }
  | { type: 'error'; message: string };

const post = (m: FromReplay, transfer: Transferable[] = []): void => self.postMessage(m, { transfer });
let ready: Promise<RolloutWorker>;

async function start(): Promise<RolloutWorker> {
  const mj = await loadMujoco({ locateFile: () => wasmUrl });
  const worker = new RolloutWorker(mj);
  worker.sim.reset(1);
  post({ type: 'ready', info: describeModel(mj, worker.sim.model), sitting: worker.sim.qposCopy() });
  return worker;
}
ready = start();
ready.catch((e: unknown) => post({ type: 'error', message: String(e) }));

self.onmessage = async (e: MessageEvent<ToReplay>): Promise<void> => {
  const { type, ask, checkpoint: c, config, seed } = e.data;
  try {
    const worker = await ready;
    const job = {
      id: 0,
      level: 1 as const,
      weights: config.weights,
      free: false,
      params: decodeFloats(c.params),
      norm: { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) },
      record: type === 'show',
      kind: { test: { seeds: type === 'show' ? [seed] : [...TEST_SEEDS] } },
    };
    const { results } = worker.run(job);
    if (type === 'show') {
      const result = results[0] as AttemptResult;
      post({ type: 'attempt', ask, result }, result.frames.map((f) => f.buffer as ArrayBuffer));
    } else {
      post({ type: 'retested', ask, seconds: results.map((r) => +r.seconds.toFixed(3)), passed: results.filter((r) => r.success).length });
    }
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
};
