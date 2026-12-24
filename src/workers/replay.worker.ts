// Runs stored brains again in the physics. Nothing is played back from a recording.
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import type { AttemptResult } from '../sim/attempt.ts';
import { type ModelInfo, describeModel } from '../sim/modelInfo.ts';
import { TEST_SEEDS } from '../train/es.ts';
import { type ExportedCheckpoint, type ExportedRun, decodeFloats } from '../train/exported.ts';
import { classJobs } from '../train/classroom.ts';
import type { EventId } from '../sim/events.ts';
import { RolloutWorker } from '../train/rollouts.ts';

/** `ask` comes back with the answer, so the page can ignore answers it no longer needs. */
export type ToReplay =
  /** Build the world of this event and describe it, so that it can be drawn. */
  | { type: 'world'; event: EventId }
  /** Every one of these brains gets one attempt, all from the same start. */
  | { type: 'show'; ask: number; config: ExportedRun['config']; checkpoints: ExportedCheckpoint[]; seed: number }
  /** This brain's practice: 36 tries. */
  | { type: 'class'; ask: number; config: ExportedRun['config']; checkpoint: ExportedCheckpoint }
  | { type: 'retest'; ask: number; config: ExportedRun['config']; checkpoint: ExportedCheckpoint };
export type FromReplay =
  | { type: 'world'; event: EventId; info: ModelInfo; sitting: Float32Array }
  | { type: 'attempts'; ask: number; results: AttemptResult[] }
  | { type: 'retested'; ask: number; seconds: number[]; passed: number }
  | { type: 'error'; message: string };

const post = (m: FromReplay, transfer: Transferable[] = []): void => self.postMessage(m, { transfer });

const engine = loadMujoco({ locateFile: () => wasmUrl });
const ready = engine.then((mj) => new RolloutWorker(mj));
ready.catch((e: unknown) => post({ type: 'error', message: String(e) }));

/** One after the other: the page needs the description of the world before the first attempt in it. */
let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<ToReplay>): void => void (queue = queue.then(() => answer(e.data)));

async function answer(m: ToReplay): Promise<void> {
  try {
    const worker = await ready;
    if (m.type === 'world') {
      const { sim } = worker.world(m.event);
      sim.reset(1);
      post({ type: 'world', event: m.event, info: describeModel(await engine, sim.model), sitting: sim.qposCopy() });
      return;
    }
    const run = (c: ExportedCheckpoint, seeds: number[], record: boolean): AttemptResult[] =>
      worker.run({
        id: 0,
        event: m.config.event,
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
}
