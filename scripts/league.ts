// The league of the hopping duel or of log rolling, played with the stored brains of a training:
//   node scripts/league.ts runs/duel-final              everybody who has fought against their own past
//   node scripts/league.ts runs/duel-basics-1 --basics  a trial run: brains that have only learned the basics
// First the AIs of every way of practising play against each other, and the best one plays for it. Then the best ones
// meet, every two of them in a room of their own. Always the newest brain of an AI, never a chosen one. In a trial run
// it is the one that passed its last exam, or the newest one of somebody who has not passed any.
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import loadMujoco from '@mujoco/mujoco';
import { BATTLES, type BattleId, isBattle } from '../src/sim/battles.ts';
import { EVENTS } from '../src/sim/events.ts';
import type { LevelId } from '../src/sim/judge.ts';
import { Policy } from '../src/sim/policy.ts';
import { ALGORITHM_IDS } from '../src/train/algorithms/index.ts';
import { worldHash } from '../src/train/config.ts';
import { beginner } from '../src/train/duellist.ts';
import { decodeFloats, encodeFloats } from '../src/train/exported.ts';
import { BEGINNER, GROUP_SEEDS, type League, type Player, type Room, closeToLeader, leagueStrength, pairs, playRoom, score, starts, table } from '../src/train/league.ts';
import { brainMeets } from '../src/train/meetOpponents.ts';
import type { Fighter } from '../src/train/rollouts.ts';
import { replaceFile } from './trainee.ts';

const [root = '', option] = process.argv.slice(2);
const basics = option === '--basics';
if (!existsSync(root)) throw new Error('which training?');

/** All folders of one training belong to the same event. */
let event: BattleId = 'duel';
function newest(folder: string): number | null {
  const dir = `${root}/${folder}`;
  if (!existsSync(`${dir}/config.json`)) return null;
  const { world, level, event: e } = JSON.parse(readFileSync(`${dir}/config.json`, 'utf8')) as { world: string; level: LevelId; event: string };
  if (!isBattle(e)) throw new Error(`nobody fights in ${e}`);
  event = e;
  if (world !== worldHash(event, level)) throw new Error(`${folder} was trained with other rules`);
  const generations = readdirSync(dir).flatMap((f) => f.match(/^gen-(\d+)\.json$/)?.[1] ?? []).map(Number);
  return generations.length ? Math.max(...generations) : null;
}
/** The highest level of the basics that this AI has passed. */
function passed(name: string): number {
  const over = (level: number): boolean => {
    const log = `${root}/${name}${level > 1 ? `-level${level}` : ''}/log.jsonl`;
    return existsSync(log) && readFileSync(log, 'utf8').split('\n').some((l) => l.startsWith('{"type":"end"') && JSON.parse(l).learnedAt !== null);
  };
  return [4, 3, 2, 1].find(over) ?? 0;
}
const everybody = readdirSync(root).flatMap((name): Player[] => {
  const [, strategy, number] = name.match(/^(\w+)-s(\d+)$/) ?? [];
  const id = ALGORITHM_IDS.find((x) => x === strategy);
  if (!id || id === 'luck') return [];
  const folder = !basics ? `${name}-duel` : passed(name) > 1 ? `${name}-level${passed(name)}` : name;
  return newest(folder) !== null ? [{ name, strategy: id, number: Number(number), folder, generation: newest(folder)! }] : [];
});
const ways = ALGORITHM_IDS.filter((id) => everybody.some((p) => p.strategy === id));
if (ways.length < 2) throw new Error(`a league needs two ways of practising, found: ${ways.join(', ') || 'none'}`);

const shape = EVENTS[event].brain;
const brains = new Map<string, Fighter>([[BEGINNER, beginner(event)]]);
for (const p of everybody) {
  const c = JSON.parse(readFileSync(`${root}/${p.folder}/gen-${p.generation}.json`, 'utf8'));
  const stored = { params: decodeFloats(c.params), norm: { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) } };
  // Somebody who has only practised alone is prepared for an opponent exactly like at the beginning of the duels.
  // Going to a place is learned at level 3. Who has not learned it is not told where the opponent is either: a goal
  // a metre away is something they have never seen, and they fall over at once (D-086).
  const { opponentSenses, goal } = BATTLES[event];
  const unknown = [goal && passed(p.name) < goal.from ? goal.senses[0] : opponentSenses[0], opponentSenses[1]] as const;
  brains.set(p.name, basics ? brainMeets(stored.params, stored.norm, shape, unknown) : stored);
}
const policies = new Map([...brains].map(([name, { params, norm }]) => [name, new Policy(params, norm, shape)]));
const arena = BATTLES[event].arena(await loadMujoco());
const play = ([a, b]: readonly [string, string], first?: number): Room => {
  const began = performance.now();
  const room = playRoom(arena, [a, b], [policies.get(a)!, policies.get(b)!], starts(first));
  const s = score([room]);
  console.log(`${a} ${s.a} : ${s.b} ${b}, ${s.drawn} draws, ${room.matches.filter((m) => m.void).length} void, ${((performance.now() - began) / 1000).toFixed(0)} s of computing`);
  return room;
};

const groups: League['groups'] = [];
const players = ways.map((strategy): Player => {
  const mine = everybody.filter((p) => p.strategy === strategy);
  if (mine.length === 1) return mine[0]!;
  const names = mine.map((p) => p.name);
  const rooms = pairs(names).map((pair) => play(pair, GROUP_SEEDS));
  groups.push({ strategy, players: mine, rooms });
  return mine.find((p) => p.name === table(names, rooms)[0]!.name)!;
});
console.log(`\nthe league: ${players.map((p) => p.name).join(', ')}`);
const names = players.map((p) => p.name);
const rooms = pairs(names).map((pair) => play(pair));
const control = names.map((name) => play([name, BEGINNER]));
const league: League = { event, basics, players, rooms, control, groups };
// Everything the page needs, in one folder: the results, and the brains exactly as they have played.
mkdirSync(`${root}/league`, { recursive: true });
for (const { name, generation } of players) {
  const { params, norm } = brains.get(name)!;
  replaceFile(`${root}/league/${name}.json`, JSON.stringify({ generation, params: encodeFloats(params), mean: encodeFloats(norm.mean), scale: encodeFloats(norm.scale) }));
}
replaceFile(`${root}/league/index.json`, JSON.stringify(league));

const lines = table(names, rooms);
const strength = leagueStrength(rooms, control);
console.log('');
for (const [i, l] of lines.entries()) {
  const s = strength.get(l.name)!;
  console.log(`${i + 1}. ${l.name}: ${l.points} points of ${l.matches} (won ${l.won}, drawn ${l.drawn}, lost ${l.lost}), strength ${s.points.toFixed(0)} ± ${s.giveOrTake.toFixed(0)}`);
}
const close = closeToLeader(lines, rooms);
console.log(close.length ? `the lead of ${lines[0]!.name} could be chance: ${close.join(', ')}` : `${lines[0]!.name} is clearly the best`);
