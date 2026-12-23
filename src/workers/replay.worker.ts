// Runs stored brains again in the physics. Nothing is played back from a recording.
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import type { AttemptResult } from '../sim/chairAttempt.ts';
import { type ModelInfo, describeModel } from '../sim/modelInfo.ts';
import { TEST_SEEDS } from '../train/es.ts';
import { type ExportedCheckpoint, type ExportedRun, decodeFloats } from '../train/exported.ts';
import { RolloutWorker } from '../train/rollouts.ts';

export type ToReplay = { type: 'show' | 'retest'; config: ExportedRun['config']; checkpoint: ExportedCheckpoint; seed: number };
export type FromReplay =
  | { type: 'ready'; info: ModelInfo }
  | { type: 'attempt'; generation: number; result: AttemptResult }
  | { type: 'retested'; generation: number; seconds: number[]; passed: number }
  | { type: 'error'; message: string };

const post = (m: FromReplay, transfer: Transferable[] = []): void => self.postMessage(m, { transfer });
let ready: Promise<RolloutWorker>;

async function start(): Promise<RolloutWorker> {
  const mj = await loadMujoco({ locateFile: () => wasmUrl });
  const worker = new RolloutWorker(mj);
  post({ type: 'ready', info: describeModel(mj, worker.sim.model) });
  return worker;
}
ready = start();
ready.catch((e: unknown) => post({ type: 'error', message: String(e) }));

self.onmessage = async (e: MessageEvent<ToReplay>): Promise<void> => {
  const { type, checkpoint: c, config, seed } = e.data;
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
      post({ type: 'attempt', generation: c.generation, result }, result.frames.map((f) => f.buffer as ArrayBuffer));
    } else {
      post({ type: 'retested', generation: c.generation, seconds: results.map((r) => +r.seconds.toFixed(3)), passed: results.filter((r) => r.success).length });
    }
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
};
