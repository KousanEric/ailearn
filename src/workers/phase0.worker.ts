// Phase 0 worker: loads its own copy of MuJoCo, then either measures speed or
// runs one attempt in real time. It never waits for the screen.
import loadMujoco, { type MainModule } from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';
import { STEPS_PER_ACTION, TIMESTEP } from '../sim/chairModel.ts';
import { ChairSim } from '../sim/chairSim.ts';
import { type ModelInfo, describeModel } from '../sim/modelInfo.ts';

export type ToWorker =
  | { type: 'init' }
  | { type: 'bench'; seconds: number }
  | { type: 'sit'; seed: number }
  | { type: 'drop'; deg: number };
export type FromWorker =
  | { type: 'ready'; info: ModelInfo; loadMs: number; heapMB: number }
  | { type: 'bench'; stepsPerSecond: number }
  | { type: 'frame'; run: number; t: number; qpos: Float32Array<ArrayBuffer>; tilt: number; lift: number; feet: number; onSeat: boolean }
  | { type: 'error'; message: string };

const post = (m: FromWorker, transfer: Transferable[] = []): void => self.postMessage(m, { transfer });
const CONTROL_DT = STEPS_PER_ACTION * TIMESTEP;
let mj: MainModule | null = null;
let sim: ChairSim | null = null;
let run = 0;

function frame(t: number): void {
  if (!sim) return;
  const qpos = sim.qposCopy() as Float32Array<ArrayBuffer>;
  const feet = (sim.contact('foot_l_floor').found > 0 ? 1 : 0) + (sim.contact('foot_r_floor').found > 0 ? 1 : 0);
  post(
    { type: 'frame', run, t, qpos, tilt: sim.chairTiltDeg(), lift: sim.frontLegHeight(), feet, onSeat: sim.contact('pelvis_seat').found > 0 },
    [qpos.buffer],
  );
}

/** Real-time loop on the worker's own clock. */
function play(seconds: number): void {
  const mine = ++run;
  const start = performance.now();
  let done = 0;
  frame(0);
  const tick = (): void => {
    if (mine !== run || !sim) return;
    const due = Math.min(seconds / CONTROL_DT, (performance.now() - start) / 1000 / CONTROL_DT);
    while (done + 1 <= due + 1e-9) {
      sim.hold();
      done++;
      frame(done * CONTROL_DT);
    }
    if (done < Math.round(seconds / CONTROL_DT)) setTimeout(tick, 8);
  };
  tick();
}

self.onmessage = async (e: MessageEvent<ToWorker>): Promise<void> => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      const t = performance.now();
      mj = await loadMujoco({ locateFile: () => wasmUrl });
      sim = new ChairSim(mj);
      const heap = (sim.data.qpos as Float64Array).buffer.byteLength / 2 ** 20;
      post({ type: 'ready', info: describeModel(mj, sim.model), loadMs: performance.now() - t, heapMB: heap });
    } else if (!sim) {
      throw new Error('physics engine is not loaded');
    } else if (m.type === 'bench') {
      run++;
      sim.reset(1);
      const before = sim.totalSteps;
      const t = performance.now();
      while (performance.now() - t < m.seconds * 1000) for (let i = 0; i < 50; i++) sim.hold();
      post({ type: 'bench', stepsPerSecond: (sim.totalSteps - before) / ((performance.now() - t) / 1000) });
    } else if (m.type === 'sit') {
      sim.reset(m.seed);
      play(10);
    } else {
      sim.reset(0, false);
      sim.tiltRigidly(m.deg);
      play(3);
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
