// The whole class: 36 practice tries of one stored brain, exactly as it practised at that moment of its training.
// Nothing is recorded for this. The brain, the way it varies and the random numbers are all known, so the
// same tries can be done again. tests/classroom.test.ts compares them with the ones the AI learned from.
import { ALGORITHMS } from './algorithms/index.ts';
import { type Mind, inGroups, oneByOne } from './algorithms/common.ts';
import { TASKS } from './config.ts';
import { type ExportedCheckpoint, type ExportedRun, decodeFloats, readExplore } from './exported.ts';
import type { Job } from './rollouts.ts';

export const CLASS = 36;
/** In every row of the class, everybody starts in exactly the same way. */
const ROWS = 6;

/** Runs trained before this view existed did not store how they varied their movements. */
export const hasClass = (config: ExportedRun['config'], c: ExportedCheckpoint): boolean => !ALGORITHMS[config.strategy].vary || c.vary !== undefined;

export function classJobs({ strategy, runSeed, level }: ExportedRun['config'], c: ExportedCheckpoint): Omit<Job, 'id'>[] {
  const brain: Mind = {
    round: c.generation,
    params: decodeFloats(c.params),
    norm: { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) },
    obsStats: new Float64Array(0), // only needed for learning
  };
  const task = TASKS[level];
  if (c.vary) {
    const how = readExplore(c.vary);
    // The twins try every start eight times: six of the eight are shown.
    if (strategy === 'grpo' || strategy === 'ppo') return inGroups(brain, runSeed, task, how, ROWS, CLASS / ROWS);
    // The others practise a few tries at a time. The class goes on where that round ended.
    return oneByOne(brain, runSeed, task, how, Infinity, CLASS);
  }
  let tries = 0;
  return ALGORITHMS[strategy].plan(brain, runSeed, task).filter((job) => {
    if (!('train' in job.kind) || tries >= CLASS) return false;
    tries += job.kind.train.samples.length;
    return true;
  });
}
