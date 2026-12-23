// Packs one training run into a file the web page can load:
//   node scripts/export-run.ts level1-s1   ->  public/runs/level1-s1.json
// Success rates are copied from the training log next to the brain they were measured on.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { ExportedRun } from '../src/train/exported.ts';

const name = process.argv[2];
if (!name) throw new Error('which run?');
const rows = readFileSync(`runs/${name}/log.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const config = JSON.parse(readFileSync(`runs/${name}/config.json`, 'utf8'));
const checkpoints = rows
  .filter((r) => r.type === 'test')
  .map((r) => {
    const c = JSON.parse(readFileSync(`runs/${name}/gen-${r.generation}.json`, 'utf8'));
    if (c.generation !== r.generation) throw new Error(`checkpoint ${r.generation} does not match its log line`);
    return {
      generation: r.generation,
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
  });
const exam = rows.filter((r) => r.type === 'exam').map((r) => ({ generation: r.generation, passed: r.passed, of: r.of }));
const out: ExportedRun = { name, level: 1, config, checkpoints, exams: exam };
mkdirSync('public/runs', { recursive: true });
writeFileSync(`public/runs/${name}.json`, JSON.stringify(out));
console.log(`${checkpoints.length} checkpoints, ${(JSON.stringify(out).length / 1024).toFixed(0)} kB`);
