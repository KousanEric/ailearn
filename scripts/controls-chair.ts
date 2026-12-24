// Did the winners of the chair final need muscles that never get weaker? They learned with the full strength of every
// joint at any speed. Here they sit the same new starts twice: like that, and with the muscles of src/sim/muscles.ts.
//   node scripts/controls-chair.ts <starts> runs/chair-final/ppo-s1 ...
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import loadMujoco, { type MainModule, type MjData, type MjModel } from '@mujoco/mujoco';
import { ChairAttempts } from '../src/sim/chairAttempt.ts';
import { Muscles } from '../src/sim/muscles.ts';
import { PERSON_JOINTS } from '../src/sim/pairBody.ts';
import { Policy } from '../src/sim/policy.ts';
import { TASKS } from '../src/train/config.ts';
import { decodeFloats } from '../src/train/exported.ts';

const [, , starts = '100', ...ais] = process.argv;
if (!ais.length) throw new Error('which AIs? For example runs/chair-final/ppo-s1');
/** Starts that no test, exam or practice has ever used. */
const seeds = Array.from({ length: Number(starts) }, (_, i) => 2_000_000 + i);
const mj = await loadMujoco();

function room(human: boolean): ChairAttempts {
  let muscles: Muscles | null = null;
  const step = (model: MjModel, data: MjData): void => {
    muscles?.update();
    mj.mj_step(model, data);
  };
  const world = new ChairAttempts(new Proxy(mj, { get: (t, key) => (key === 'mj_step' ? step : Reflect.get(t, key)) }) as MainModule);
  if (human) {
    // The body of the chair event has the same joints and the same strength as one of the two people, up to the elbows.
    const { model, data } = world.sim;
    const joints = PERSON_JOINTS.slice(0, model.nu);
    const speedAt = joints.map((_, i) => (model.jnt_dofadr as Int32Array)[(model.actuator_trnid as Int32Array)[2 * i]!]!);
    const limit = model.actuator_forcerange as Float64Array;
    if (joints.some((j, i) => limit[2 * i] !== -j.neg || limit[2 * i + 1] !== j.pos)) throw new Error('not the same body');
    muscles = new Muscles(model, data, joints, speedAt);
  }
  return world;
}
const [before, human] = [room(false), room(true)];
for (const dir of ais) {
  const rows = readFileSync(`${dir}/log.jsonl`, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const learnedAt = rows.at(-1).learnedAt as number | null;
  if (learnedAt === null) throw new Error(`${dir} has not learned it`);
  const c = JSON.parse(readFileSync(`${dir}/gen-${learnedAt}.json`, 'utf8')) as { params: string; mean: string; scale: string };
  const mind = new Policy(decodeFloats(c.params), { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) });
  const passed = (world: ChairAttempts): number => seeds.filter((s) => world.run([mind], s, { level: 1, weights: TASKS.chair[1].weights, stopOnSuccess: true }).success).length;
  console.log(`${basename(dir)}: ${passed(before)} of ${seeds.length} as it learned, ${passed(human)} with human muscles`);
}
