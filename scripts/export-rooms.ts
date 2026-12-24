// Copies the results of the rooms into public/rooms, so that the published website can show them without a trainer:
//   RUNS=runs/chair,runs/backs node scripts/export-rooms.ts
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { ROOTS, eventOf, liveStatus, rawFile } from './packRun.ts';

const to = `${import.meta.dirname}/../public/rooms`;
rmSync(to, { recursive: true, force: true });
const events = ROOTS.map((root) => {
  const status = liveStatus(1, root);
  if (!status.ais.length) throw new Error(`no rooms to export in ${root}`);
  const event = eventOf(root);
  mkdirSync(`${to}/${event}/view`, { recursive: true });
  writeFileSync(`${to}/${event}/status.json`, JSON.stringify(status));
  writeFileSync(`${to}/${event}/model.json`, rawFile('model.json', root));
  for (const { name } of status.ais) writeFileSync(`${to}/${event}/view/${name}.json`, rawFile(`${name}/view.json`, root));
  console.log(`${event}: ${status.ais.length} AIs, ${status.ais.filter((a) => a.finished).length} of them finished`);
  return event;
});
if (new Set(events).size < events.length) throw new Error('one set of runs for each event, please');
writeFileSync(`${to}/index.json`, JSON.stringify(events));
