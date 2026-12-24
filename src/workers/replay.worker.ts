// Runs stored brains again in the physics. Nothing is played back from a recording.
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import type { AttemptResult } from '../sim/chairAttempt.ts';
import { type ModelInfo, describeModel } from '../sim/modelInfo.ts';
import { TEST_SEEDS } from '../train/es.ts';
import { type ExportedCheckpoint, type ExportedRun, decodeFloats } from '../train/exported.ts';
import { classJobs } from '../train/classroom.ts';
import { RolloutWorker } from '../train/rollouts.ts';

/** `ask` comes back with the answer, so the page can ignore answers it no longer needs. */
export type ToReplay =
  /** Every one of these brains gets one attempt, all from the same start. */
  | { type: 'show'; ask: number; config: ExportedRun['config']; checkpoints: ExportedCheckpoint[]; seed: number }
  /** This brain's practice: 36 tries. */
  | { type: 'class'; ask: number; config: ExportedRun['config']; checkpoint: ExportedCheckpoint }
  | { type: 'retest'; ask: number; config: ExportedRun['config']; checkpoint: ExportedCheckpoint };
export type FromReplay =
  | { type: 'ready'; info: ModelInfo; sitting: Float32Array }
  | { type: 'attempts'; ask: number; results: AttemptResult[] }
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
  const m = e.data;
  try {
    const worker = await ready;
    const run = (c: ExportedCheckpoint, seeds: number[], record: boolean): AttemptResult[] =>
      worker.run({
        id: 0,
        level: m.config.level,
        weights: m.config.weights,
        free: false,
        params: decodeFloats(c.params),
        norm: { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) },
        record,
        kind: { test: { seeds } },
      }).results;
    if (m.type !== 'retest') {
      const results = m.type === 'show' ? m.checkpoints.map((c) => run(c, [m.seed], true)[0] as AttemptResult) : classJobs(m.config, m.checkpoint).flatMap((job) => worker.run({ ...job, id: 0, record: true }).results);
      post({ type: 'attempts', ask: m.ask, results }, results.flatMap((r) => r.frames.map((f) => f.buffer as ArrayBuffer)));
    } else {
      const results = run(m.checkpoint, [...TEST_SEEDS], false);
      post({ type: 'retested', ask: m.ask, seconds: results.map((r) => +r.seconds.toFixed(3)), passed: results.filter((r) => r.success).length });
    }
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
};
