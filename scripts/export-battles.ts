// Copies the matches and the leagues into public/, so that the published website can show them without a trainer:
//   RUNS=runs/chair,runs/duel,runs/roll node scripts/export-battles.ts
// Events without matches are left out. The page simulates every match itself, so it only needs the brains and the results.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { isBattle } from '../src/sim/battles.ts';
import { ROOTS, duelStatus, eventOf, rawFile } from './packRun.ts';

const to = `${import.meta.dirname}/../public`;
for (const kind of ['matches', 'league']) rmSync(`${to}/${kind}`, { recursive: true, force: true });
for (const root of ROOTS) {
  const event = eventOf(root);
  if (!isBattle(event)) continue;
  const status = duelStatus(root);
  if (status.ais.length) {
    let brains = 0;
    for (const { name, tests } of status.ais) {
      mkdirSync(`${to}/matches/${event}/${name}`, { recursive: true });
      // Generation 0 and every generation that has taken an official test: these are the ones the page lets you choose.
      for (const g of new Set([0, ...tests.map((t) => t.generation)])) {
        writeFileSync(`${to}/matches/${event}/${name}/${g}.json`, rawFile(`${name}/gen-${g}.json`, root));
        brains++;
      }
    }
    writeFileSync(`${to}/matches/${event}/index.json`, JSON.stringify(status));
    console.log(`${event}: ${status.ais.length} AIs with matches, ${brains} brains`);
  }
  if (existsSync(`${root}/league/index.json`)) {
    mkdirSync(`${to}/league/${event}`, { recursive: true });
    const files = readdirSync(`${root}/league`).filter((f) => f.endsWith('.json'));
    for (const f of files) writeFileSync(`${to}/league/${event}/${f}`, rawFile(`league/${f}`, root));
    console.log(`${event}: a league of ${files.length - 1} AIs`);
  }
}
