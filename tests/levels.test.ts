import loadMujoco from '@mujoco/mujoco';
import { describe, expect, it } from 'vitest';
import { ALGORITHMS, ALGORITHM_IDS } from '../src/train/algorithms/index.ts';
import { TASKS, worldHash } from '../src/train/config.ts';
import { Learner, type RunJobs, graduated } from '../src/train/learner.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

describe('going on to the next level', () => {
  it('has different rules for every level', () => {
    expect(new Set([worldHash('chair', 1), worldHash('chair', 2), worldHash('chair', 3)]).size).toBe(3);
  });
  it.each(ALGORITHM_IDS)('%s keeps its brain, starts its practice at zero and can go on', async (id) => {
    const worker = new RolloutWorker(await loadMujoco());
    const levels: number[] = [];
    const run: RunJobs = async (jobs) =>
      jobs.map((job, i) => {
        levels.push(job.level);
        return worker.run({ ...job, id: i });
      });
    const one = new Learner(ALGORITHMS[id], 1);
    await one.advance(run); // the first test
    await one.advance(run); // one round of practice
    const brain = Float32Array.from(one.snapshot.mind.params);
    const two = new Learner(ALGORITHMS[id], 1, Infinity, graduated(ALGORITHMS[id], one.snapshot.mind), TASKS.chair[2]);
    expect(two.snapshot.mind.params).toEqual(brain);
    expect(two.snapshot.counters.simSteps).toBe(0);
    expect(two.testDue).toBe(true);
    levels.length = 0;
    const test = await two.advance(run);
    expect(test.rows[0]?.type).toBe('test');
    const first = ALGORITHMS[id].plan(two.snapshot.mind, 1, TASKS.chair[2]);
    expect(JSON.stringify(first)).not.toContain('"random"'); // it is not a beginner any more
    await two.advance(run);
    expect(new Set(levels)).toEqual(new Set([2]));
    expect(two.snapshot.counters.simSteps).toBeGreaterThan(0);
  });
});
