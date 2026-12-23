import type { Job, JobResult } from './rollouts.ts';

/** Thrown when training is paused halfway through a generation. That generation is simply done again later. */
export class Paused extends Error {}

/**
 * Hand out jobs one at a time, so a fast worker never waits for a slow one.
 * Results keep the job order, so the number of workers never changes what is learned.
 */
export async function dispatch(
  jobs: readonly Omit<Job, 'id'>[],
  workers: readonly ((job: Omit<Job, 'id'>) => Promise<JobResult>)[],
  paused: () => boolean = () => false,
): Promise<JobResult[]> {
  const out = new Array<JobResult>(jobs.length);
  let next = 0;
  await Promise.all(
    workers.map(async (work) => {
      while (next < jobs.length && !paused()) {
        const i = next++;
        out[i] = await work(jobs[i] as Omit<Job, 'id'>);
      }
    }),
  );
  // Also when paused and started again at once: some jobs may never have been handed out.
  if (paused() || next < jobs.length) throw new Paused();
  return out;
}
