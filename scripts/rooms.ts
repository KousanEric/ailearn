// Trains several AIs per room, one learning strategy per room, all on the same task.
//   node scripts/rooms.ts --per-room 3 --hours 33 --threads 2
// Run the same command again to continue after an interruption. A larger --per-room adds AIs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import loadMujoco from '@mujoco/mujoco';
import { ChairSim } from '../src/sim/chairSim.ts';
import { describeModel } from '../src/sim/modelInfo.ts';
import type { Job, JobResult } from '../src/train/rollouts.ts';
import { STRATEGIES, STRATEGY_IDS, type StrategyId } from '../src/train/strategies.ts';
import { dispatch } from '../src/train/dispatch.ts';
import type { RunJobs } from '../src/train/learner.ts';
import { Trainee } from './trainee.ts';

const { values: arg } = parseArgs({
  options: {
    root: { type: 'string', default: 'runs/rooms' },
    rooms: { type: 'string', default: STRATEGY_IDS.join(',') },
    'per-room': { type: 'string', default: '3' },
    hours: { type: 'string', default: '33' }, // simulated practice for each AI
    threads: { type: 'string', default: '2' },
    'max-generations': { type: 'string', default: 'Infinity' }, // for checks only
  },
});
mkdirSync(arg.root, { recursive: true });
const mj = await loadMujoco();
const sim = new ChairSim(mj);
writeFileSync(`${arg.root}/model.json`, JSON.stringify(describeModel(mj, sim.model)));
sim.dispose();

const threads = Array.from({ length: Number(arg.threads) }, () => new Worker(new URL('./train-thread.ts', import.meta.url)));
await Promise.all(threads.map((w) => new Promise((done, fail) => w.once('message', done).once('error', fail))));
let nextId = 0;
const work = threads.map(
  (w) => (job: Omit<Job, 'id'>) =>
    new Promise<JobResult>((done, fail) => {
      w.once('message', (r: JobResult) => {
        w.off('error', fail);
        done(r);
      });
      w.once('error', fail);
      w.postMessage({ ...job, id: nextId++ });
    }),
);
const run: RunJobs = (jobs) => dispatch(jobs, work);

const budget = Math.round((Number(arg.hours) * 3600) / 0.004);
const ais: Trainee[] = [];
for (let seed = 1; seed <= Number(arg['per-room']); seed++) {
  for (const id of arg.rooms.split(',')) ais.push(new Trainee(arg.root, STRATEGIES[id as StrategyId], seed, budget));
}
const limit = Number(arg['max-generations']);
for (;;) {
  // Whoever has practised least goes next, so all rooms move forward together.
  const next = ais.filter((a) => !a.finished && (a.testDue || a.generation < limit)).sort((a, b) => Number(b.testDue) - Number(a.testDue) || a.simSteps - b.simSteps)[0];
  if (!next) break;
  const note = await next.advance(run);
  if (note) console.log(note);
}
console.log('all rooms finished');
for (const w of threads) await w.terminate();
