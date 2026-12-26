// The whole class: 36 practice tries (18 if two people try together, 12 if three do) of one stored brain, exactly as it practised at that moment of its training.
// Nothing is recorded for this. The brain, the way it varies and the random numbers are all known, so the
// same tries can be done again. tests/classroom.test.ts compares them with the ones the AI learned from.
import { ALGORITHMS } from './algorithms/index.ts';
import { EVENTS, type EventId } from '../sim/events.ts';
import { type Mind, inGroups, oneByOne } from './algorithms/common.ts';
import { levelAt } from '../sim/judge.ts';
import { TASKS } from './config.ts';
import { type ExportedCheckpoint, type ExportedRun, decodeFloats, readExplore } from './exported.ts';
import type { Job } from './rollouts.ts';

/** 36 figures: attempts of one person each, half as many of two, or a third as many of three. */
export const classSize = (event: EventId): number => (event === 'chair' ? 36 : event === 'toss' ? 12 : 18);
/** In every row of the class, everybody starts in exactly the same way. */
export const ROWS = 6;

/** Runs trained before this view existed did not store how they varied their movements. */
export const hasClass = (config: ExportedRun['config'], c: ExportedCheckpoint): boolean => !ALGORITHMS[config.strategy].vary || c.vary !== undefined;

export function classJobs({ strategy, runSeed, event, level }: ExportedRun['config'], c: ExportedCheckpoint): Omit<Job, 'id'>[] {
  const brain: Mind = {
    round: c.generation,
    shape: EVENTS[event].brain,
    params: decodeFloats(c.params),
    norm: { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) },
    obsStats: new Float64Array(0), // only needed for learning
  };
  const task = { ...levelAt(TASKS[event], level), ...(c.help && { help: c.help }), ...(c.easier && { easier: c.easier }) };
  const size = classSize(event);
  if (c.vary) {
    const how = readExplore(c.vary);
    // The twins try every start eight times: six of the eight are shown.
    if (strategy === 'grpo' || strategy === 'ppo') return inGroups(brain, runSeed, task, how, ROWS, size / ROWS);
    // The others practise a few tries at a time. The class goes on where that round ended.
    return oneByOne(brain, runSeed, task, how, Infinity, size);
  }
  let tries = 0;
  return ALGORITHMS[strategy].plan(brain, runSeed, task).filter((job) => {
    if (!('train' in job.kind) || tries >= size) return false;
    // Whole jobs of four: the last one may have to be cut.
    job.kind.train.samples = job.kind.train.samples.slice(0, size - tries);
    tries += job.kind.train.samples.length;
    return true;
  });
}
