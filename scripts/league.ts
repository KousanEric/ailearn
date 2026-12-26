// The league of the hopping duel or of log rolling, played with the stored brains of a training:
//   node scripts/league.ts runs/duel-final              everybody who has fought against their own past
//   node scripts/league.ts runs/duel-basics-1 --basics  a trial run: brains that have only learned the basics
//   ... --failed es,grpo --practising mbpo              the page names the ways of practising that have no graduate (yet)
// First the AIs of every way of practising play against each other, and the best one plays for it. Then the best ones
// meet, every two of them in a room of their own. Always the newest brain of an AI, never a chosen one. In a trial run
// it is the one that passed its last exam, or the newest one of somebody who has not passed any.
// THREADS=1 plays one match after the other; the result is the same, it only takes longer.
// A league that counts is also written to leagues/<event>, which belongs to the repository: the website shows it from there.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import loadMujoco from '@mujoco/mujoco';
import { MATCH_TIME } from '../src/sim/attempt.ts';
import { BATTLES, type BattleId, isBattle } from '../src/sim/battles.ts';
import { EVENTS } from '../src/sim/events.ts';
import { type LevelId, levelAt } from '../src/sim/judge.ts';
import { ALGORITHM_IDS, type AlgorithmId } from '../src/train/algorithms/index.ts';
import { TASKS, worldHash } from '../src/train/config.ts';
import { beginner } from '../src/train/duellist.ts';
import { decodeFloats, encodeFloats } from '../src/train/exported.ts';
import { ALONE_SEEDS, BEGINNER, GROUP_SEEDS, type League, type Played, type Player, type Room, beforeOf, closeToLeader, leagueStrength, pairs, progress, score, starts, table } from '../src/train/league.ts';
import { chunk } from '../src/train/learner.ts';
import { brainMeets } from '../src/train/meetOpponents.ts';
import { type Fighter, RolloutWorker } from '../src/train/rollouts.ts';
import type { Delivery, Order } from './league-thread.ts';
import { replaceFile } from './trainee.ts';

const { positionals, values: arg } = parseArgs({ allowPositionals: true, options: { basics: { type: 'boolean', default: false }, failed: { type: 'string', default: '' }, practising: { type: 'string', default: '' } } });
const [root = ''] = positionals;
const { basics } = arg;
const waysIn = (list: string): AlgorithmId[] => list.split(',').filter(Boolean).map((id) => {
  if (!(ALGORITHM_IDS as readonly string[]).includes(id)) throw new Error(`what is ${id}?`);
  return id as AlgorithmId;
});
const absent = { failed: waysIn(arg.failed), practising: waysIn(arg.practising) };
if (!existsSync(root)) throw new Error('which training?');

/** All folders of one training belong to the same event. */
let event: BattleId = 'duel';
const generationsOf = (folder: string): number[] => readdirSync(`${root}/${folder}`).flatMap((f) => f.match(/^gen-(\d+)\.json$/)?.[1] ?? []).map(Number).sort((a, b) => a - b);
function newest(folder: string): number | null {
  const dir = `${root}/${folder}`;
  if (!existsSync(`${dir}/config.json`)) return null;
  const { world, level, event: e } = JSON.parse(readFileSync(`${dir}/config.json`, 'utf8')) as { world: string; level: LevelId; event: string };
  if (!isBattle(e)) throw new Error(`nobody fights in ${e}`);
  event = e;
  if (world !== worldHash(event, level)) throw new Error(`${folder} was trained with other rules`);
  return generationsOf(folder).at(-1) ?? null;
}
/** The highest level of the basics that this AI has passed. */
function passed(name: string): number {
  const over = (level: number): boolean => {
    const log = `${root}/${name}${level > 1 ? `-level${level}` : ''}/log.jsonl`;
    return existsSync(log) && readFileSync(log, 'utf8').split('\n').some((l) => l.startsWith('{"type":"end"') && JSON.parse(l).learnedAt !== null);
  };
  return [5, 4, 3, 2, 1].find(over) ?? 0;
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
function read(folder: string, generation: number): Fighter {
  const c = JSON.parse(readFileSync(`${root}/${folder}/gen-${generation}.json`, 'utf8'));
  return { params: decodeFloats(c.params), norm: { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) } };
}
for (const p of everybody) {
  const stored = read(p.folder, p.generation);
  // The oldest brain in a folder of matches is generation 0, and the next one is the graduate of the basics.
  if (!basics) brains.set(beforeOf(p.name), read(p.folder, generationsOf(p.folder)[1]!));
  // Somebody who has only practised alone is prepared for an opponent exactly like at the beginning of the duels.
  // Going to a place is learned at level 3. Who has not learned it is not told where the opponent is either: a goal
  // a metre away is something they have never seen, and they fall over at once (D-086).
  const { opponentSenses, goal } = BATTLES[event];
  const unknown = [goal && passed(p.name) < goal.from ? goal.senses[0] : opponentSenses[0], opponentSenses[1]] as const;
  brains.set(p.name, basics ? brainMeets(stored.params, stored.norm, shape, unknown) : stored);
}
const threads = Array.from({ length: Number(process.env['THREADS'] ?? 2) }, () => new Worker(new URL('./league-thread.ts', import.meta.url)));
/** The matches of one room, ten at a time to whoever has nothing to do. They come back in the order of the starts. */
const play = async ([a, b]: readonly [string, string], first?: number): Promise<Room> => {
  const began = performance.now();
  const parts = chunk(starts(first), 10);
  const done: Played[][] = [];
  let next = 0;
  await Promise.all(
    threads.map(async (thread) => {
      while (next < parts.length) {
        const id = next++;
        done[id] = await new Promise<Played[]>((ok, fail) => {
          thread.once('error', fail);
          thread.once('message', (d: Delivery) => (thread.off('error', fail), ok(d.matches)));
          thread.postMessage({ id, event, brains: [brains.get(a)!, brains.get(b)!], seeds: parts[id]!, limit: MATCH_TIME } satisfies Order);
        });
      }
    }),
  );
  const room: Room = { a, b, matches: done.flat() };
  const s = score([room]);
  console.log(`${a} ${s.a} : ${s.b} ${b}, ${s.drawn} draws, ${room.matches.filter((m) => m.void).length} void, ${((performance.now() - began) / 1000).toFixed(0)} s`);
  return room;
};
const playAll = async (all: readonly (readonly [string, string])[], first?: number): Promise<Room[]> => {
  const rooms: Room[] = [];
  for (const pair of all) rooms.push(await play(pair, first));
  return rooms;
};

const groups: League['groups'] = [];
const players: Player[] = [];
for (const strategy of ways) {
  const mine = everybody.filter((p) => p.strategy === strategy);
  const names = mine.map((p) => p.name);
  const rooms = await playAll(pairs(names), GROUP_SEEDS);
  if (mine.length > 1) groups.push({ strategy, players: mine, rooms });
  players.push(mine.length > 1 ? mine.find((p) => p.name === table(names, rooms)[0]!.name)! : mine[0]!);
}
console.log(`\nthe league: ${players.map((p) => p.name).join(', ')}`);
const names = players.map((p) => p.name);
const rooms = await playAll(pairs(names));
const control = await playAll(names.map((name) => [name, BEGINNER] as const));
const before = basics ? undefined : await playAll(everybody.map((p) => [p.name, beforeOf(p.name)] as const));
for (const t of threads) void t.terminate();
/** What could everybody still do alone when the matches began? Practice for a later level can push an earlier one out of the memory. */
async function aloneBefore(level: LevelId): Promise<League['alone']> {
  const worker = new RolloutWorker(await loadMujoco());
  const seeds = starts(ALONE_SEEDS);
  const passes = everybody.map(({ name }) => {
    const folder = `${name}-level${passed(name)}`;
    const { results } = worker.run({ ...levelAt(TASKS[event], level), id: 0, ...read(folder, newest(folder)!), kind: { test: { seeds } } });
    const n = results.filter((r) => r.success).length;
    console.log(`${name}, alone at level ${level} right before its first match: ${n} of ${seeds.length}`);
    return [name, n] as const;
  });
  return { level, tries: seeds.length, passed: Object.fromEntries(passes) };
}
const { alone: likeAMatch } = BATTLES[event];
const alone = basics || !likeAMatch ? undefined : await aloneBefore(likeAMatch);
const league: League = { event, matchTime: MATCH_TIME, basics, players, absent, rooms, control, before, alone, groups };
// Everything the page needs, in one folder: the results, and the brains exactly as they have played.
for (const folder of [`${root}/league`, ...(basics ? [] : [`${import.meta.dirname}/../leagues/${event}`])]) {
  rmSync(folder, { recursive: true, force: true }); // nobody from an earlier league may stay behind
  mkdirSync(folder, { recursive: true });
  for (const { name, generation } of players) {
    const { params, norm } = brains.get(name)!;
    replaceFile(`${folder}/${name}.json`, JSON.stringify({ generation, params: encodeFloats(params), mean: encodeFloats(norm.mean), scale: encodeFloats(norm.scale) }));
  }
  replaceFile(`${folder}/index.json`, JSON.stringify(league));
}

const lines = table(names, rooms);
const strength = leagueStrength(rooms, control);
console.log('');
for (const [i, l] of lines.entries()) {
  const s = strength.get(l.name)!;
  console.log(`${i + 1}. ${l.name}: ${l.points} points of ${l.matches} (won ${l.won}, drawn ${l.drawn}, lost ${l.lost}), strength ${s.points.toFixed(0)} ± ${s.giveOrTake.toFixed(0)}`);
}
for (const r of before ?? []) console.log(`${r.a}, compared with itself before its first match: ${progress(r)}`);
const close = closeToLeader(lines, rooms);
console.log(close.length ? `the lead of ${lines[0]!.name} could be chance: ${close.join(', ')}` : `${lines[0]!.name} is clearly the best`);
