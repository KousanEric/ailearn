// Trains several AIs per room, one way of learning per room, all on the same task.
//   node scripts/rooms.ts --per-room 5 --hours 6 --threads 2
// Run the same command again to continue after an interruption. A larger --per-room adds AIs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import loadMujoco from '@mujoco/mujoco';
import { isBattle } from '../src/sim/battles.ts';
import { EVENTS, type EventId } from '../src/sim/events.ts';
import { describeModel } from '../src/sim/modelInfo.ts';
import { ALGORITHM_IDS, type AlgorithmId } from '../src/train/algorithms/index.ts';
import { LAST_BASIC, duelName } from './duel-trainee.ts';
import { type AiSpec, aiName } from './trainee.ts';

const { values: arg } = parseArgs({
  options: {
    root: { type: 'string', default: 'runs/rooms' },
    event: { type: 'string', default: 'chair' },
    rooms: { type: 'string', default: ALGORITHM_IDS.join(',') },
    'per-room': { type: 'string', default: '5' },
    'first-seed': { type: 'string', default: '1' },
    hours: { type: 'string', default: '6' }, // simulated practice for each AI
    threads: { type: 'string', default: '2' },
    helpers: { type: 'string', default: '0' }, // extra threads for each AI, that only let it try things
    duels: { type: 'string', default: '0' }, // simulated hours of matches against its own past, for everybody who has passed the last level
    climb: { type: 'string', default: '1' }, // go on to this level after learning the ones below, with the same hours for each
  },
});
mkdirSync(arg.root, { recursive: true });
const mj = await loadMujoco();
const event = arg.event as EventId;
writeFileSync(`${arg.root}/model.json`, JSON.stringify(describeModel(mj, EVENTS[event].open(mj).sim.model)));

interface Ai extends AiSpec {
  simSteps: number;
  finished: boolean;
  busy: boolean;
}
const steps = (hours: string): number => Math.round((Number(hours) * 3600) / 0.004);
const budget = steps(arg.hours);
if (Number(arg.duels) > 0 && !isBattle(event)) throw new Error('only the hopping duel and log rolling have matches');
const first = Number(arg['first-seed']);
const ais: Ai[] = [];
for (let seed = first; seed < first + Number(arg['per-room']); seed++) {
  for (const id of arg.rooms.split(',')) ais.push({ root: arg.root, event, algorithm: id as AlgorithmId, seed, budget, level: 1, simSteps: -1, finished: false, busy: false });
}

/** Each thread keeps taking whichever AI has practised least, so all rooms move forward together. */
async function keepBusy(): Promise<void> {
  const thread = new Worker(new URL('./train-thread.ts', import.meta.url), { workerData: Number(arg.helpers) });
  const answer = <T>(): Promise<T> => new Promise((done, fail) => thread.once('message', done).once('error', fail));
  await answer();
  for (;;) {
    const ai = ais.filter((a) => !a.finished && !a.busy).sort((a, b) => a.simSteps - b.simSteps)[0];
    if (!ai) break;
    ai.busy = true;
    const { root, algorithm, seed, level, duel } = ai;
    thread.removeAllListeners('error');
    const result = answer<{ note: string | null; simSteps: number; finished: boolean; learned: boolean }>();
    thread.postMessage({ root, event, algorithm, seed, budget: ai.budget, level, ...(duel && { duel }) } satisfies AiSpec);
    const { note, simSteps, finished, learned } = await result;
    Object.assign(ai, { simSteps, finished, busy: false });
    if (note) console.log(note);
    else if (finished) console.log(`${duel ? duelName(ai) : aiName(ai)}: already finished`);
    if (finished && learned && level < Number(arg.climb)) Object.assign(ai, { level: level + 1, simSteps: -1, finished: false });
    else if (finished && learned && isBattle(event) && level === LAST_BASIC[event] && Number(arg.duels) > 0) Object.assign(ai, { duel: true, budget: steps(arg.duels), simSteps: -1, finished: false });
  }
  await thread.terminate();
}
await Promise.all(Array.from({ length: Number(arg.threads) }, keepBusy));
console.log('all rooms finished');
