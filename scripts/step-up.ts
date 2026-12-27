// Why do some AIs forget everything right after they go up a level? (D-120, and for the race D-123)
//   node scripts/step-up.ts <folder with saved states> <ai> <level> <way> <hours> [until-learned]        prints one line for every test
// It begins at the moment at which an AI passed the level below, and lets it practise the next level in one of four ways.
// Only two things differ: `sling`: the sling carries 60% of the weight again, as in our program. `free`: there is no sling.
// `empty`: the notebook of old moments starts empty, as in our program. `kept`: the old moments stay in it.
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import loadMujoco from '@mujoco/mujoco';
import type { EventId } from '../src/sim/events.ts';
import { type LevelId, levelAt } from '../src/sim/judge.ts';
import { ALGORITHMS, type AlgorithmId } from '../src/train/algorithms/index.ts';
import { TASKS, type Task } from '../src/train/config.ts';
import { Learner, type RunJobs, type Snapshot, graduated, simHours } from '../src/train/learner.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

const [, , root = '', ai = '', to = '4', way = 'sling-empty', hours = '2', stop = ''] = process.argv;
const level = Number(to) as LevelId;
const below = `${root}/${ai}${level > 2 ? `-level${level - 1}` : ''}`;
const { event, strategy, runSeed } = JSON.parse(readFileSync(`${below}/config.json`, 'utf8')) as { event: EventId; strategy: AlgorithmId; runSeed: number };
const { mind } = deserialize(readFileSync(`${below}/state.bin`)) as Snapshot;

const old = { ...(mind as unknown as { notebook?: unknown; moments?: number }) };
const start = graduated(ALGORITHMS[strategy], mind);
if (way.endsWith('kept')) {
  if (!old.notebook) throw new Error(`${ai} has no notebook`);
  Object.assign(start.mind, { notebook: old.notebook, moments: old.moments });
}
const { sling, ...free } = levelAt(TASKS[event], level);
const task: Task = way.startsWith('free') ? free : { ...free, ...(sling && { sling }) };

const worker = new RolloutWorker(await loadMujoco());
const run: RunJobs = async (jobs) => jobs.map((job, i) => worker.run({ ...job, id: i }));
const learner = new Learner(ALGORITHMS[strategy], runSeed, Infinity, start, task);
const began = performance.now();
while (simHours(learner.snapshot.counters.simSteps) < Number(hours) || learner.testDue) {
  const { help } = learner;
  const { rows } = await learner.advance(run);
  for (const row of rows) {
    if (row.type !== 'test' && row.type !== 'exam') continue;
    const { simSteps } = learner.snapshot.counters;
    const seconds = row.type === 'test' ? { seconds: row.seconds } : {}; // how far every single try got
    console.log(JSON.stringify({ ai, level, way, type: row.type, hours: +simHours(simSteps).toFixed(2), generation: row.generation, passed: row.passed, of: row.of, median: row.median, ...seconds, help, minutes: +((performance.now() - began) / 60000).toFixed(1) }));
  }
  if (learner.finished && stop === 'until-learned') break;
  learner.finished = false; // otherwise a passed exam does not end it: everybody practises for the same time
}
