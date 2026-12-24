// Control experiment for "back to back": the last brain of an AI gets up with a partner, with links that
// have no spring, and with the partner taken away. The third one has to fail, the second one must not.
//   node scripts/controls-backs.ts runs/backs-pilot-1/td3-s101 [starts]
import { readFileSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import loadMujoco from '@mujoco/mujoco';
import { BacksAttempts } from '../src/sim/backsAttempt.ts';
import type { BacksMeasurement } from '../src/sim/backsJudge.ts';
import { sensorAt } from '../src/sim/backsSim.ts';
import { PERSON_QPOS } from '../src/sim/pairBody.ts';
import { Policy } from '../src/sim/policy.ts';
import { TASKS } from '../src/train/config.ts';
import { decodeFloats } from '../src/train/exported.ts';

const [, , dir, starts = '100'] = process.argv;
if (!dir) throw new Error('which AI? For example runs/backs-pilot-1/td3-s101');
const last = Math.max(...readdirSync(dir).flatMap((f) => /^gen-(\d+)\.json$/.exec(f)?.[1] ?? []).map(Number));
const brain = JSON.parse(readFileSync(`${dir}/gen-${last}.json`, 'utf8')) as { params: string; mean: string; scale: string };
const { level } = JSON.parse(readFileSync(`${dir}/config.json`, 'utf8')) as { level: 1 | 2 | 3 };
const mind = (): Policy => new Policy(decodeFloats(brain.params), { mean: decodeFloats(brain.mean), scale: decodeFloats(brain.scale) });
/** Starts that no test, exam or practice has ever used. */
const seeds = Array.from({ length: Number(starts) }, (_, i) => 2_000_000 + i);
const mj = await loadMujoco();

function report(what: string, world: BacksAttempts): void {
  const all = seeds.map((s) => world.run([mind(), mind()], s, { level, weights: TASKS.backs[level].weights, stopOnSuccess: true }));
  const why: Record<string, number> = {};
  for (const r of all) if (!r.success) why[r.failed ?? 'time-up'] = (why[r.failed ?? 'time-up'] ?? 0) + 1;
  const most = (f: (r: (typeof all)[number]) => number): string => Math.max(...all.map(f)).toFixed(2);
  console.log(`${basename(dir as string)}, ${what}: ${all.filter((r) => r.success).length}/${all.length}, longest hold ${most((r) => r.seconds)} s, hips up to ${most((r) => r.facts['topHip'] as number)} m`, why);
}

report('with a partner', new BacksAttempts(mj));

// The links keep their damping and lose their spring, so they cannot throw anybody up.
const slack = new BacksAttempts(mj);
const ref = slack.sim.model.eq_solref as Float64Array;
const LAG = ref[0] as number;
for (const i of [0, 1]) ref.set([-1e-6, -2 / (0.95 * LAG)], 2 * i);
report('links without a spring', slack);

// B sits three metres away and the links are open. The brain and the judge are told that B is always as high
// as A and touches A's back, so nothing ends the attempt because of B: it is only about what A can do alone.
const alone = new BacksAttempts(mj);
const { sim } = alone;
const reset = sim.reset.bind(sim);
sim.reset = (seed, unequal) => {
  reset(seed, unequal);
  (sim.data.qpos as Float64Array)[PERSON_QPOS]! -= 3;
  (sim.data.eq_active as Uint8Array).fill(0);
  mj.mj_forward(sim.model, sim.data);
};
const inner = alone as unknown as { measure(m: BacksMeasurement): void };
const measure = inner.measure.bind(alone);
const [all, bottom, left, right] = ['a_all', 'a_bottom', 'a_foot_l', 'a_foot_r'].map(sensorAt) as [number, number, number, number];
inner.measure = (m) => {
  measure(m);
  const s = sim.data.sensordata as Float64Array;
  const touching = (i: number): number => s[i] as number;
  for (const pair of [m.hip, m.bottom, m.up]) pair[1] = pair[0];
  m.otherFloorContacts = touching(all) - touching(bottom) - touching(left) - touching(right);
  m.backsTouch = true;
  m.pull = [0, 0];
};
report('partner taken away', alone);
