// The class on screen must be the class that practised: the same tries, down to the last digit.
import loadMujoco from '@mujoco/mujoco';
import { expect, test } from 'vitest';
import { ALGORITHMS, ALGORITHM_IDS } from '../src/train/algorithms/index.ts';
import { classJobs, classSize, hasClass } from '../src/train/classroom.ts';
import { TASKS, worldHash } from '../src/train/config.ts';
import { type ExportedCheckpoint, type ExportedRun, encodeFloats, storeExplore } from '../src/train/exported.ts';
import { Learner, TEST_EVERY } from '../src/train/learner.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

const worker = new RolloutWorker(await loadMujoco());

test.each(ALGORITHM_IDS)('%s: the class does what the AI learned from', async (strategy) => {
  const learner = new Learner(ALGORITHMS[strategy], 5);
  let practised: number[] = [];
  const run = async (jobs: Parameters<Parameters<Learner['advance']>[0]>[0]) => jobs.map((j) => worker.run({ ...j, id: 0 }));
  for (let round = 0; round < 4; round++) await learner.advance(run); // a test and three rounds
  const { mind } = learner.snapshot;
  const vary = learner.algorithm.vary?.(mind);
  const text = (a: Float32Array): string => encodeFloats(a.slice());
  // Through JSON, like everything that reaches the page.
  const stored = JSON.parse(JSON.stringify({ generation: mind.round, params: text(mind.params), mean: text(mind.norm.mean), scale: text(mind.norm.scale), ...(vary && { vary: storeExplore(vary) }) })) as ExportedCheckpoint;
  const config: ExportedRun['config'] = { event: 'chair', level: 1, weights: TASKS.chair[1].weights, testEvery: TEST_EVERY, runSeed: 5, world: worldHash('chair', 1), strategy, budget: null };
  await learner.advance(async (jobs) => {
    const done = await run(jobs);
    practised = done.flatMap((d) => d.results.map((r) => r.score));
    return done;
  });

  expect(hasClass(config, stored)).toBe(true);
  const shown = classJobs(config, stored).flatMap((j) => worker.run({ ...j, id: 0 }).results.map((r) => r.score));
  expect(shown).toHaveLength(classSize('chair'));
  if (strategy === 'grpo' || strategy === 'ppo') shown.slice(0, 4 * 6).forEach((score, i) => expect(score).toBe(practised[Math.floor(i / 6) * 8 + (i % 6)]));
  else {
    const both = Math.min(shown.length, practised.length);
    expect(both).toBeGreaterThan(0);
    expect(shown.slice(0, both)).toEqual(practised.slice(0, both));
  }
});
