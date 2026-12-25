import loadMujoco from '@mujoco/mujoco';
import { describe, expect, it } from 'vitest';
import { ALGORITHMS, ALGORITHM_IDS, type Mind } from '../src/train/algorithms/index.ts';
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
  it.each(['ppo', 'grpo'] as const)('%s varies its movements widely again at the next level, but not in the duels', (id) => {
    const sizes = (mind: Mind): number[] => {
      const how = ALGORITHMS[id].vary!(mind);
      return how.kind === 'noise' ? how.sigma : [];
    };
    const learned = (): Mind => {
      const mind = ALGORITHMS[id].start(1) as Mind & { logSigma: Float64Array };
      mind.logSigma.fill(Math.log(0.04));
      return mind;
    };
    const first = sizes(ALGORITHMS[id].start(1));
    expect(sizes(graduated(ALGORITHMS[id], learned()).mind)).toEqual(first);
    for (const s of sizes(graduated(ALGORITHMS[id], learned(), true).mind)) expect(s).toBeCloseTo(0.04, 9);
  });
});
