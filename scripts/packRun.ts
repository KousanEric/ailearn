// Reads training runs from disk. Used by the export script and by the live page's server.
// Read-only: nothing here can influence a training run.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { addRow, emptyHistory } from '../src/train/history.ts';
import { simHours } from '../src/train/learner.ts';
import type { ExportedCheckpoint, ExportedRun, LiveAi, LiveStatus } from '../src/train/exported.ts';

const ROOT = 'runs/rooms';

/** A running trainer may be halfway through its last line: that line is simply not there yet. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readLog(name: string): any[] {
  return readFileSync(`${ROOT}/${name}/log.jsonl`, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return line ? [JSON.parse(line)] : [];
      } catch {
        return [];
      }
    });
}
export const readConfig = (name: string): ExportedRun['config'] => JSON.parse(readFileSync(`${ROOT}/${name}/config.json`, 'utf8'));

export function packCheckpoint(name: string, generation: number): ExportedCheckpoint {
  const r = readLog(name).find((x) => x.type === 'test' && x.generation === generation);
  const c = JSON.parse(readFileSync(`${ROOT}/${name}/gen-${generation}.json`, 'utf8'));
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
  };
}

export function packRun(name: string): ExportedRun {
  const rows = readLog(name);
  return {
    name,
    level: 1,
    config: readConfig(name),
    checkpoints: rows.filter((r) => r.type === 'test').map((r) => packCheckpoint(name, r.generation)),
    exams: rows.filter((r) => r.type === 'exam').map((r) => ({ generation: r.generation, passed: r.passed, of: r.of })),
  };
}

/** Progress of every AI in every room. */
export function liveStatus(): LiveStatus {
  let newest = 0;
  const ais: LiveAi[] = [];
  for (const name of existsSync(ROOT) ? readdirSync(ROOT).sort() : []) {
    const [, strategy, number] = name.match(/^(\w+)-s(\d+)$/) ?? [];
    if (!strategy || !existsSync(`${ROOT}/${name}/log.jsonl`)) continue;
    newest = Math.max(newest, statSync(`${ROOT}/${name}/log.jsonl`).mtimeMs);
    const history = emptyHistory();
    for (const row of readLog(name)) addRow(history, row);
    ais.push({ ...history, name, strategy, number: Number(number), budgetHours: simHours(readConfig(name).budget ?? 0) });
  }
  return { secondsSinceUpdate: (Date.now() - newest) / 1000, ais };
}

/** A file the trainer wrote for the page, as it is. */
export const rawFile = (path: string): string => readFileSync(`${ROOT}/${path}`, 'utf8');
