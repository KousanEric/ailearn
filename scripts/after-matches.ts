// Can a fighter still do the basics, alone, after hours of matches? (D-129)
//   node scripts/after-matches.ts <training> <ai> [hours, for example 0,1,3,8,24] [tries]
// It prints one line of JSON. The lines of all nine fighters are in findings/after-matches-1.json.
import { readFileSync, readdirSync } from 'node:fs';
import loadMujoco from '@mujoco/mujoco';
import { BATTLES, isBattle } from '../src/sim/battles.ts';
import type { LevelId } from '../src/sim/judge.ts';
import { TASKS } from '../src/train/config.ts';
import { decodeFloats } from '../src/train/exported.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

/** The level that is most like a match: hopping with pushes, and a log that turns freely. */
const LIKE_A_MATCH: Record<string, LevelId> = { duel: 4, roll: 3 };
/** Starts that are used nowhere else. */
const SEEDS = 8_300_000;

const [, , root = '', ai = '', when = '0,1,3,8,24', many = '40'] = process.argv;
const folder = `${root}/${ai}-duel`;
const { event } = JSON.parse(readFileSync(`${folder}/config.json`, 'utf8')) as { event: string };
if (!isBattle(event)) throw new Error(`nobody fights in ${event}`);
const level = LIKE_A_MATCH[event]!;
// Generation 0 has never practised. After it there is one stored brain for every hour of matches.
const stored = readdirSync(folder).flatMap((f) => f.match(/^gen-(\d+)\.json$/)?.[1] ?? []).map(Number).sort((a, b) => a - b).slice(1);
const worker = new RolloutWorker(await loadMujoco());
// Somebody who is alone feels nobody. A fighter has not been in that situation since its first match, so it is told that
// an average opponent is there. Before the first match this makes no difference.
const [from, to] = BATTLES[event].opponentSenses;
const seeds = Array.from({ length: Number(many) }, (_, i) => SEEDS + i);
const hours = when.split(',').map(Number);
const passed = hours.map((hour) => {
  const { params, mean, scale } = JSON.parse(readFileSync(`${folder}/gen-${stored[hour]!}.json`, 'utf8')) as Record<string, string>;
  const calm = decodeFloats(scale!).map((x, i) => (i >= from && i < to ? 0 : x));
  const { results } = worker.run({ ...TASKS[event][level]!, id: 0, params: decodeFloats(params!), norm: { mean: decodeFloats(mean!), scale: calm }, kind: { test: { seeds } } });
  return results.filter((r) => r.success).length;
});
console.log(JSON.stringify({ event, ai, level, tries: seeds.length, hours, passed }));
