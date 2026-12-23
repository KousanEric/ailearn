// Reads training runs from disk. Used by the export script and by the live page's server.
// Read-only: nothing here can influence a training run.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import type { ExportedCheckpoint, ExportedRun, LiveRun } from '../src/train/exported.ts';

/** A running trainer may be halfway through its last line: that line is simply not there yet. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function readLog(name: string): any[] {
  return readFileSync(`runs/${name}/log.jsonl`, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return line ? [JSON.parse(line)] : [];
      } catch {
        return [];
      }
    });
}
export const readConfig = (name: string): ExportedRun['config'] => JSON.parse(readFileSync(`runs/${name}/config.json`, 'utf8'));

export function packCheckpoint(name: string, generation: number): ExportedCheckpoint {
  const r = readLog(name).find((x) => x.type === 'test' && x.generation === generation);
  const c = JSON.parse(readFileSync(`runs/${name}/gen-${generation}.json`, 'utf8'));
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

/** Progress of every run whose name starts with `prefix`. */
export function liveRuns(prefix: string): LiveRun[] {
  if (!existsSync('runs')) return [];
  return readdirSync('runs')
    .filter((n) => n.startsWith(prefix) && existsSync(`runs/${n}/log.jsonl`))
    .sort()
    .map((name) => {
      const rows = readLog(name);
      const last = rows.findLast((r) => r.type === 'generation');
      const end = rows.find((r) => r.type === 'end');
      return {
        name,
        generation: last?.generation ?? 0,
        attempts: last?.attempts ?? 0,
        simHours: ((last?.simSteps ?? 0) * 0.004) / 3600,
        secondsSinceUpdate: (Date.now() - statSync(`runs/${name}/log.jsonl`).mtimeMs) / 1000,
        finished: Boolean(end),
        learnedAt: end?.learnedAt ?? null,
        tests: rows.filter((r) => r.type === 'test').map((r) => ({ generation: r.generation, passed: r.passed, of: r.of, median: r.median, best: r.best })),
        exams: rows.filter((r) => r.type === 'exam').map((r) => ({ generation: r.generation, passed: r.passed, of: r.of })),
      };
    });
}
