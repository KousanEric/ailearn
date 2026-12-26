// Reads training runs from disk. Used by the export script and by the live page's server.
// Read-only: nothing here can influence a training run.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { addRow, emptyHistory, keptBrains } from '../src/train/history.ts';
import { type DuelStatus, duelAi } from '../src/train/duelHistory.ts';
import { BATTLES, isBattle } from '../src/sim/battles.ts';
import { EVENTS, type EventId } from '../src/sim/events.ts';
import type { LevelId } from '../src/sim/judge.ts';
import type { AlgorithmId } from '../src/train/algorithms/index.ts';
import { simHours } from '../src/train/learner.ts';
import type { ExportedCheckpoint, ExportedRun, LiveAi, LiveStatus, PublishedRun, TestNumbers } from '../src/train/exported.ts';

/** RUNS=runs/pilot-rl npx vite: look at another set of runs. Several sets, one for each event, are separated by commas. */
export const ROOTS = (process.env['RUNS'] ?? 'runs/rooms').split(',');
const FIRST = ROOTS[0] as string;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const logs = new Map<string, { version: string; rows: any[] }>();
/** A running trainer may be halfway through its last line: that line is simply not there yet. A log that has not changed is not read again. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readLog(name: string, root: string): readonly any[] {
  const file = `${root}/${name}/log.jsonl`;
  const { mtimeMs, size } = statSync(file);
  const version = `${mtimeMs} ${size}`;
  const known = logs.get(file);
  if (known?.version === version) return known.rows;
  const rows = readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return line ? [JSON.parse(line)] : [];
      } catch {
        return [];
      }
    });
  logs.set(file, { version, rows });
  return rows;
}
/** Has anybody practised in this set of runs yet? */
export const hasBegun = (root: string): boolean => existsSync(root) && readdirSync(root).some((name) => existsSync(`${root}/${name}/log.jsonl`));
/** Whether somebody there has begun to fight against their own past. */
export const hasMatches = (root: string): boolean => readdirSync(root).some((name) => name.endsWith('-duel') && existsSync(`${root}/${name}/log.jsonl`));
export const readConfig = (name: string, root = FIRST): ExportedRun['config'] =>
  ({ event: 'chair', ...JSON.parse(readFileSync(`${root}/${name}/config.json`, 'utf8')) }); // the first runs did not say which event

/** The numbers of one test, from its line in the log. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function testNumbers(r: any): TestNumbers {
  return {
    generation: r.generation,
    passed: r.passed,
    of: r.of,
    median: r.median,
    best: r.best,
    seconds: r.seconds ?? null,
    attempts: r.attempts,
    simHours: r.simHours,
  };
}
type StoredBrain = Omit<ExportedCheckpoint, keyof TestNumbers>;
export function packBrain(name: string, generation: number, root = FIRST): StoredBrain {
  const c = JSON.parse(readFileSync(`${root}/${name}/gen-${generation}.json`, 'utf8'));
  if (c.generation !== generation) throw new Error(`no tested brain for generation ${generation}`);
  return {
    params: c.params,
    mean: c.mean,
    scale: c.scale,
    ...(c.vary && { vary: c.vary }),
    ...(c.help && { help: c.help }),
    ...(c.easier && { easier: c.easier }),
  };
}

export function packCheckpoint(name: string, generation: number, root = FIRST): ExportedCheckpoint {
  const r = readLog(name, root).find((x) => x.type === 'test' && x.generation === generation);
  if (!r) throw new Error(`no test of generation ${generation}`);
  return { ...testNumbers(r), ...packBrain(name, generation, root) };
}

export function packRun(name: string, root = FIRST): PublishedRun {
  const rows = readLog(name, root);
  const tests = rows.filter((r) => r.type === 'test').map(testNumbers);
  const exams = rows.filter((r) => r.type === 'exam').map((r) => ({ generation: r.generation, passed: r.passed, of: r.of }));
  return { name, config: readConfig(name, root), tests, exams, brains: keptBrains({ tests, exams }) };
}

/** Progress of every AI in every room at level 1, which is what the rooms are about. Other levels only when asked for. */
export function liveStatus(level: LevelId = 1, root = FIRST): LiveStatus {
  let newest = 0;
  const ais: LiveAi[] = [];
  for (const name of existsSync(root) ? readdirSync(root).sort() : []) {
    const [, strategy, number] = name.match(level === 1 ? /^(\w+)-s(\d+)$/ : new RegExp(`^(\\w+)-s(\\d+)-level${level}$`)) ?? [];
    if (!strategy || !existsSync(`${root}/${name}/log.jsonl`)) continue;
    newest = Math.max(newest, statSync(`${root}/${name}/log.jsonl`).mtimeMs);
    const history = emptyHistory();
    for (const row of readLog(name, root)) addRow(history, row);
    // How far it is right now, between two tests.
    const now = `${root}/${name}/now.json`;
    if (!history.finished && existsSync(now)) {
      newest = Math.max(newest, statSync(now).mtimeMs);
      const row = JSON.parse(readFileSync(now, 'utf8'));
      if (row.generation > history.generation) addRow(history, row);
    }
    ais.push({ ...history, name, strategy: strategy as AlgorithmId, number: Number(number), budgetHours: simHours(readConfig(name, root).budget ?? 0) });
  }
  return { secondsSinceUpdate: (Date.now() - newest) / 1000, ais };
}

/** The same for an event with a climb: every AI at the highest level it has reached. */
export function climbStatus(root: string, levels: number): LiveStatus {
  const by = ([1, 2, 3, 4, 5] as const).slice(0, levels).map((level) => liveStatus(level, root));
  const ais = by[0]!.ais.map((first): LiveAi => {
    const climbed = by.flatMap((s, i) => s.ais.filter((a) => a.strategy === first.strategy && a.number === first.number).map((ai) => ({ ai, level: (i + 1) as LevelId })));
    const { ai, level } = climbed.at(-1)!;
    const passed: number[] = [];
    let [hours, attempts] = [0, 0];
    for (const { ai: a } of climbed) {
      hours += a.simHours;
      attempts += a.attempts;
      if (a.learnedAt !== null) passed.push(hours);
    }
    // Between two levels it has learned one and not yet begun with the next.
    return { ...ai, attempts, finished: ai.finished && (ai.learnedAt === null || level === levels), climb: { passed, hours, level } };
  });
  return { secondsSinceUpdate: Math.min(...by.map((s) => s.secondsSinceUpdate)), ais };
}
/** What the rooms of this set of runs show. In the chair event all rooms stay at level 1. */
export function roomsStatus(root = FIRST): LiveStatus {
  const event = eventOf(root);
  return event === 'chair' ? liveStatus(1, root) : climbStatus(root, Object.keys(EVENTS[event].goal).length);
}

/** Everybody who has begun to fight against their own past. */
export function duelStatus(root = FIRST): DuelStatus {
  let newest = 0;
  const names = existsSync(root) ? readdirSync(root).filter((n) => /^\w+-s\d+-duel$/.test(n) && existsSync(`${root}/${n}/log.jsonl`)) : [];
  const ais = names.sort().map((name) => {
    newest = Math.max(newest, ...['log.jsonl', 'now.json'].map((f) => `${root}/${name}/${f}`).filter(existsSync).map((f) => statSync(f).mtimeMs));
    const { strategy, runSeed, world, budget, event, duel } = readConfig(name, root) as ExportedRun['config'] & { duel?: { matchTime?: number } };
    if (!isBattle(event)) throw new Error(`nobody fights in ${event}`);
    const matchTime = duel?.matchTime ?? BATTLES[event].firstTime;
    const now = `${root}/${name}/now.json`;
    return duelAi({ name, event, strategy, number: runSeed, world, matchTime, budgetHours: simHours(budget ?? 0) }, readLog(name, root), existsSync(now) ? JSON.parse(readFileSync(now, 'utf8')) : undefined);
  });
  return { secondsSinceUpdate: (Date.now() - newest) / 1000, ais };
}

/** A file the trainer wrote for the page, as it is. */
export const rawFile = (path: string, root = FIRST): string => readFileSync(`${root}/${path}`, 'utf8');
/** The event that this set of runs is about. */
export function eventOf(root = FIRST): EventId {
  const first = existsSync(root) ? readdirSync(root).sort().find((name) => existsSync(`${root}/${name}/log.jsonl`)) : undefined;
  return first ? readConfig(first, root).event : 'chair';
}
