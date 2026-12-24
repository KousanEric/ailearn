// Packs training runs into files the web page can load, with a list of them:
//   node scripts/export-run.ts                 all of them   ->  public/runs/*.json and public/runs/index.json
//   node scripts/export-run.ts ppo-s1 es-s2    only these
// The first one is what a new visitor sees: whoever learned it with the least practice, or else held the chair
// longest in its last test. Success rates are copied from the training log next to the brain they were measured on.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { ExportedRunInfo } from '../src/train/exported.ts';
import { liveStatus, packRun } from './packRun.ts';

const { ais } = liveStatus();
ais.sort((a, b) => (a.learnedAt === null ? 1 : 0) - (b.learnedAt === null ? 1 : 0) || (a.learnedAt !== null ? a.simHours - b.simHours : (b.tests.at(-1)?.median ?? 0) - (a.tests.at(-1)?.median ?? 0)));
const names = process.argv.length > 2 ? process.argv.slice(2) : ais.map((a) => a.name);
if (!names.length) throw new Error('nothing to pack');
rmSync('public/runs', { recursive: true, force: true });
mkdirSync('public/runs', { recursive: true });
const list: ExportedRunInfo[] = names.map((name) => {
  const run = packRun(name);
  const text = JSON.stringify(run);
  writeFileSync(`public/runs/${name}.json`, text);
  console.log(`${name}: ${(text.length / 1024).toFixed(0)} kB`);
  return { name, strategy: run.config.strategy, seed: run.config.runSeed };
});
writeFileSync('public/runs/index.json', JSON.stringify(list));
