// Reads training runs from disk. Used by the export script and by the live page's server.
// Read-only: nothing here can influence a training run.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { addRow, emptyHistory } from '../src/train/history.ts';
import type { EventId } from '../src/sim/events.ts';
import type { LevelId } from '../src/sim/judge.ts';
import type { AlgorithmId } from '../src/train/algorithms/index.ts';
import { simHours } from '../src/train/learner.ts';
import type { ExportedCheckpoint, ExportedRun, LiveAi, LiveStatus } from '../src/train/exported.ts';

/** RUNS=runs/pilot-rl npx vite: look at another set of runs. Several sets, one for each event, are separated by commas. */
export const ROOTS = (process.env['RUNS'] ?? 'runs/rooms').split(',');
const FIRST = ROOTS[0] as string;

/** A running trainer may be halfway through its last line: that line is simply not there yet. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readLog(name: string, root: string): any[] {
  return readFileSync(`${root}/${name}/log.jsonl`, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return line ? [JSON.parse(line)] : [];
      } catch {
        return [];
      }
    });
}
export const readConfig = (name: string, root = FIRST): ExportedRun['config'] =>
  ({ event: 'chair', ...JSON.parse(readFileSync(`${root}/${name}/config.json`, 'utf8')) }); // the first runs did not say which event

export function packCheckpoint(name: string, generation: number, root = FIRST): ExportedCheckpoint {
  const r = readLog(name, root).find((x) => x.type === 'test' && x.generation === generation);
  const c = JSON.parse(readFileSync(`${root}/${name}/gen-${generation}.json`, 'utf8'));
  if (!r || c.generation !== generation) throw new Error(`no tested brain for generation ${generation}`);
  return {
    generation,
    passed: r.passed,
    of: r.of,
    median: r.median,
    best: r.best,
    seconds: r.seconds ?? null,
    attempts: r.attempts,
    simHours: r.simHours,
    params: c.params,
    mean: c.mean,
    scale: c.scale,
    ...(c.vary && { vary: c.vary }),
    ...(c.help && { help: c.help }),
  };
}

export function packRun(name: string, root = FIRST): ExportedRun {
  const rows = readLog(name, root);
  return {
    name,
    config: readConfig(name, root),
    checkpoints: rows.filter((r) => r.type === 'test').map((r) => packCheckpoint(name, r.generation, root)),
    exams: rows.filter((r) => r.type === 'exam').map((r) => ({ generation: r.generation, passed: r.passed, of: r.of })),
  };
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

/** A file the trainer wrote for the page, as it is. */
export const rawFile = (path: string, root = FIRST): string => readFileSync(`${root}/${path}`, 'utf8');
/** The event that this set of runs is about. */
export function eventOf(root = FIRST): EventId {
  const { ais } = liveStatus(1, root);
  return ais[0] ? readConfig(ais[0].name, root).event : 'chair';
}
