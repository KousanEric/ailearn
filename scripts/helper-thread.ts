// One of several threads that let the same AI try things. Each has its own copy of the physics engine.
import { parentPort } from 'node:worker_threads';
import loadMujoco from '@mujoco/mujoco';
import { type Job, type JobResult, RolloutWorker } from '../src/train/rollouts.ts';
import { busySeconds } from './trainee.ts';

export interface Helped {
  result: JobResult;
  /** How long this thread has worked for it. */
  seconds: number;
}
const ready = loadMujoco().then((mj) => new RolloutWorker(mj));
parentPort?.on('message', async (job: Omit<Job, 'id'>) => {
  const worker = await ready;
  const from = busySeconds();
  const result = worker.run({ ...job, id: 0 });
  parentPort?.postMessage({ result, seconds: busySeconds() - from } satisfies Helped);
});
