// Packs training runs into files the web page can load, with a list of them:
//   node scripts/export-run.ts steady-s1 explorer-s2   ->  public/runs/*.json and public/runs/index.json
// The first one is what a new visitor sees. Success rates are copied from the training log
// next to the brain they were measured on.
import { mkdirSync, writeFileSync } from 'node:fs';
import type { ExportedRunInfo } from '../src/train/exported.ts';
import { packRun } from './packRun.ts';

const names = process.argv.slice(2);
if (!names.length) throw new Error('which runs?');
mkdirSync('public/runs', { recursive: true });
const list: ExportedRunInfo[] = names.map((name) => {
  const run = packRun(name);
  const text = JSON.stringify(run);
  writeFileSync(`public/runs/${name}.json`, text);
  console.log(`${name}: ${(text.length / 1024).toFixed(0)} kB`);
  return { name, strategy: run.config.strategy, seed: run.config.runSeed };
});
writeFileSync('public/runs/index.json', JSON.stringify(list));
