// The result of the experiment, by the rules of docs/EXPERIMENT.md:  node scripts/compare.ts
import { ALGORITHM_IDS } from '../src/train/algorithms/index.ts';
import { PLANNED, compareRooms, summarise } from '../src/train/compare.ts';
import { EN } from '../src/ui/words.ts';
import { liveStatus } from './packRun.ts';

const { ais } = liveStatus();
const rooms = ALGORITHM_IDS.flatMap((id) => {
  const mine = ais.filter((a) => a.strategy === id);
  return mine.length ? [summarise(id, mine)] : [];
});
if (ais.some((a) => !a.finished)) console.log('NOT FINISHED: some AIs are still practising. Nothing below is a result yet.\n');
const hours = (x: number): string => (x < Infinity ? `${x.toFixed(2)} h` : 'not learned');
for (const r of rooms) {
  console.log(`${EN.ways[r.id].name.padEnd(20)} ${r.learned} of ${r.ais.length} learned, typically after ${hours(r.hours)}; last test ${r.hold.toFixed(1)} s (${r.holdRange.map((x) => x.toFixed(1)).join(' to ')})`);
}
console.log('');
for (const { hypothesis, first, second } of PLANNED) {
  const a = rooms.find((r) => r.id === first);
  const b = rooms.find((r) => r.id === second);
  if (!a || !b) continue;
  const c = compareRooms(a, b);
  const say = (v: string): string => (v === 'first' ? `${first} better` : v === 'second' ? `${second} better` : v);
  console.log(`${hypothesis}  ${first} against ${second}: learned sooner in ${c.byHours} of ${c.pairs} pairs (${say(c.hours)}); held longer in ${c.byHold} (${say(c.hold)})`);
}
