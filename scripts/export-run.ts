// Packs one training run into a file the web page can load:
//   node scripts/export-run.ts level1-s1   ->  public/runs/level1-s1.json
// Success rates are copied from the training log next to the brain they were measured on.
import { mkdirSync, writeFileSync } from 'node:fs';
import { packRun } from './packRun.ts';

const name = process.argv[2];
if (!name) throw new Error('which run?');
const text = JSON.stringify(packRun(name));
mkdirSync('public/runs', { recursive: true });
writeFileSync(`public/runs/${name}.json`, text);
console.log(`${name}: ${(text.length / 1024).toFixed(0)} kB`);
