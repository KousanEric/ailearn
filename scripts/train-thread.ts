// Trains one AI at a time, from one test to the next. Everything is on disk in between.
import { Worker, parentPort, workerData } from 'node:worker_threads';
import loadMujoco from '@mujoco/mujoco';
import { dispatch } from '../src/train/dispatch.ts';
import type { RunJobs } from '../src/train/learner.ts';
import { type Job, type JobResult, RolloutWorker } from '../src/train/rollouts.ts';
import { DuelTrainee } from './duel-trainee.ts';
import type { Helped } from './helper-thread.ts';
import { type AiSpec, Trainee, busySeconds } from './trainee.ts';

const worker = new RolloutWorker(await loadMujoco());
let helped = 0; // seconds that helpers have worked
/** They only do the trying. The number of helpers never changes what is learned, only how long it takes. */
const helpers = Array.from({ length: workerData as number }, () => {
  const thread = new Worker(new URL('./helper-thread.ts', import.meta.url));
  return (job: Omit<Job, 'id'>): Promise<JobResult> =>
    new Promise((done, fail) => {
      thread.once('error', fail);
      thread.once('message', ({ result, seconds }: Helped) => {
        thread.off('error', fail);
        helped += seconds;
        done(result);
      });
      thread.postMessage(job);
    });
});
const run: RunJobs = async (jobs) =>
  // Handing out a single job would only make it slower.
  helpers.length < 2 || jobs.length < 2 ? jobs.map((job, id) => worker.run({ ...job, id })) : dispatch(jobs, helpers);

parentPort?.on('message', async (spec: AiSpec) => {
  if (spec.duel) {
    const ai = new DuelTrainee(spec);
    const note = ai.duellist.finished ? null : await ai.untilTested(run, () => busySeconds() + helped);
    parentPort?.postMessage({ note, simSteps: ai.duellist.snapshot.counters.simSteps, finished: ai.duellist.finished, learned: false });
    return;
  }
  const ai = new Trainee(spec);
  const note = ai.learner.finished ? null : await ai.untilTested(run, () => busySeconds() + helped);
  parentPort?.postMessage({ note, simSteps: ai.learner.snapshot.counters.simSteps, finished: ai.learner.finished, learned: ai.learned });
});
parentPort?.postMessage('ready');
