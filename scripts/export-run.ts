// Packs training runs into files the web page can load, with a list of them:
//   RUNS=runs/chair,runs/backs node scripts/export-run.ts     all of them   ->  public/runs/*.json and public/runs/index.json
//   node scripts/export-run.ts chair-ppo-s1 chair-es-s2       only these
// The first one of every event is what a new visitor sees: whoever learned the highest level, with the least practice, or else
// got furthest in its last test. Success rates are copied from the training log next to the brain they were measured on.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { ExportedRunInfo } from '../src/train/exported.ts';
import { ROOTS, eventOf, liveStatus, packRun } from './packRun.ts';

const wanted = process.argv.slice(2);
rmSync('public/runs', { recursive: true, force: true });
mkdirSync('public/runs', { recursive: true });
const list: ExportedRunInfo[] = ROOTS.flatMap((root) => {
  const ais = ([5, 4, 3, 2, 1] as const).flatMap((level) => liveStatus(level, root).ais.map((a) => ({ ...a, level })));
  const learned = (a: (typeof ais)[number]): number => (a.learnedAt === null ? 0 : a.level);
  ais.sort((a, b) => learned(b) - learned(a) || (learned(a) ? a.simHours - b.simHours : (b.tests.at(-1)?.median ?? 0) - (a.tests.at(-1)?.median ?? 0)));
  const event = eventOf(root);
  return ais.flatMap((ai) => {
    const name = `${event}-${ai.name}`; // two events may have an AI of the same name
    if (wanted.length && !wanted.includes(name)) return [];
    const { config, ...run } = packRun(ai.name, root);
    const text = JSON.stringify({ ...run, name, config });
    writeFileSync(`public/runs/${name}.json`, text);
    console.log(`${name}: ${(text.length / 1024).toFixed(0)} kB`);
    return [{ name, event, strategy: config.strategy, seed: config.runSeed, level: config.level }];
  });
});
if (!list.length) throw new Error('nothing to pack');
writeFileSync('public/runs/index.json', JSON.stringify(list));
