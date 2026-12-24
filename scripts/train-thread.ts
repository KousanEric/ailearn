// Trains one AI at a time, from one test to the next. Everything is on disk in between.
import { parentPort } from 'node:worker_threads';
import loadMujoco from '@mujoco/mujoco';
import { RolloutWorker } from '../src/train/rollouts.ts';
import { type AiSpec, Trainee } from './trainee.ts';

const worker = new RolloutWorker(await loadMujoco());
parentPort?.on('message', async (spec: AiSpec) => {
  const ai = new Trainee(spec);
  const note = ai.learner.finished ? null : await ai.untilTested(async (jobs) => jobs.map((job, id) => worker.run({ ...job, id })));
  parentPort?.postMessage({ note, simSteps: ai.learner.snapshot.counters.simSteps, finished: ai.learner.finished, learned: ai.learned });
});
parentPort?.postMessage('ready');
