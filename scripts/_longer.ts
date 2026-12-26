// longer.ts <folder A> <folder B> <seconds> [from] [how many]: the newest brains of two fighters (or one against itself) with another time limit (must be copied into scripts/ to run)
import { readFileSync, readdirSync } from 'node:fs';
import loadMujoco from '@mujoco/mujoco';
import { BATTLES, isBattle } from '/Users/yuhan/ai-sports-day/src/sim/battles.ts';
import { DUEL_RULES } from '/Users/yuhan/ai-sports-day/src/sim/duelJudge.ts';
import { EVENTS } from '/Users/yuhan/ai-sports-day/src/sim/events.ts';
import { Policy } from '/Users/yuhan/ai-sports-day/src/sim/policy.ts';
import { ROLL_RULES } from '/Users/yuhan/ai-sports-day/src/sim/rollJudge.ts';
import { decodeFloats } from '/Users/yuhan/ai-sports-day/src/train/exported.ts';
const [, , fa = '', fb = '', limit = '60', from = '0', many = '20'] = process.argv;
const { event } = JSON.parse(readFileSync(`${fa}/config.json`, 'utf8'));
if (!isBattle(event)) throw new Error(event);
for (const rules of [DUEL_RULES, ROLL_RULES]) (rules as { matchTime: number }).matchTime = Number(limit); // only to find out what a longer match would do
const load = (f: string): Policy => {
  const g = Math.max(...readdirSync(f).flatMap((n) => n.match(/^gen-(\d+)\.json$/)?.[1] ?? []).map(Number));
  const c = JSON.parse(readFileSync(`${f}/gen-${g}.json`, 'utf8'));
  return new Policy(decodeFloats(c.params), { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) }, EVENTS[event as 'duel'].brain);
};
const both = [load(fa), load(fb)] as const;
const arena = BATTLES[event].arena(await loadMujoco());
const n = Number(many);
const [seconds, wins]: [number[], [number, number]] = [[], [0, 0]];
let [whole, together] = [0, 0];
for (let i = 0; i < n; i++) {
  const swap = i % 2 === 1; // half of the matches from each side
  const m = arena.match(swap ? [both[1], both[0]] : both, 7_000_000 + Number(from) + i);
  if (m.winner === null) m.seconds >= Number(limit) - 0.01 ? whole++ : together++;
  else {
    wins[swap ? 1 - m.winner : m.winner]!++;
    seconds.push(m.seconds);
  }
}
seconds.sort((x, y) => x - y);
console.log(`${fa.replace('runs/', '')} against ${fa === fb ? 'itself' : fb.replace('runs/', '')}, ${limit} s: ${n} matches, won ${wins.join(' : ')}, drawn ${whole + together} (time over ${whole}, both lost ${together}); decided after ${seconds[seconds.length >> 1]?.toFixed(1)} s (middle), ${seconds.at(-1)?.toFixed(1)} s (longest)`);
