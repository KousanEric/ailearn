// The result of a final, by the rules of docs/EXPERIMENT.md and docs/EXPERIMENT-EVENTS.md:
//   RUNS=runs/backs-final-human node scripts/compare.ts
import { EVENTS } from '../src/sim/events.ts';
import { ALGORITHM_IDS, type AlgorithmId } from '../src/train/algorithms/index.ts';
import { type Verdict, byHeight, compareClimbs, compareRooms, planned, summarise } from '../src/train/compare.ts';
import type { LiveAi } from '../src/train/exported.ts';
import { EN } from '../src/ui/words.ts';
import { ROOTS, eventOf, roomsStatus } from './packRun.ts';

const { ais } = roomsStatus();
const event = eventOf(ROOTS[0]!);
const of = (id: AlgorithmId): LiveAi[] => ais.filter((a) => a.strategy === id);
const rooms = ALGORITHM_IDS.filter((id) => of(id).length > 0);
const waiting = ais.filter((a) => !a.finished).map((a) => `${a.strategy} ${a.number}`);
if (waiting.length) console.log(`NOT FINISHED: ${waiting.join(', ')}. Nothing below is a result yet.\n`);
const say = (v: Verdict, first: string, second: string): string => (v === 'first' ? `${first} better` : v === 'second' ? `${second} better` : v);

if (event === 'chair') {
  const sums = new Map(rooms.map((id) => [id, summarise(id, of(id))]));
  const hours = (x: number): string => (x < Infinity ? `${x.toFixed(2)} h` : 'not learned');
  for (const r of sums.values()) {
    console.log(`${EN.ways[r.id].name.padEnd(20)} ${r.learned} of ${r.ais.length} learned, typically after ${hours(r.hours)}; last test ${r.hold.toFixed(1)} s (${r.holdRange.map((x) => x.toFixed(1)).join(' to ')})`);
  }
  console.log('');
  for (const { hypothesis, first, second } of planned(rooms)) {
    const c = compareRooms(sums.get(first)!, sums.get(second)!);
    console.log(`${hypothesis}  ${first} against ${second}: learned sooner in ${c.byHours} of ${c.pairs} pairs (${say(c.hours, first, second)}); held longer in ${c.byHold} (${say(c.hold, first, second)})`);
  }
} else {
  const levels = Object.keys(EVENTS[event].goal).length;
  for (const id of rooms) {
    const each = byHeight(of(id)).map((a) => `AI ${a.number} level ${a.climb!.passed.length}${a.climb!.passed.length ? ` (${a.climb!.passed.map((h) => h.toFixed(1)).join(', ')} h)` : ''}`);
    console.log(`${EN.ways[id].name.padEnd(20)} of ${levels} levels: ${each.join('; ')}`);
  }
  console.log('');
  for (const { hypothesis, first, second } of planned(rooms)) {
    const c = compareClimbs(of(first), of(second));
    console.log(`${hypothesis}  ${first} against ${second}: better in ${c.won} of ${c.pairs} pairs (${say(c.verdict, first, second)})`);
  }
}
