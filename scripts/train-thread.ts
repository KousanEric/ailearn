import { parentPort } from 'node:worker_threads';
import loadMujoco from '@mujoco/mujoco';
import { type Job, RolloutWorker } from '../src/train/rollouts.ts';

const worker = new RolloutWorker(await loadMujoco());
parentPort?.on('message', (job: Job) => parentPort?.postMessage(worker.run(job)));
parentPort?.postMessage('ready');
