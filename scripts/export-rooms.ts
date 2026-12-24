// Copies the result of the rooms into public/rooms, so that the published website can show it without a trainer:
//   node scripts/export-rooms.ts
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { liveStatus, rawFile } from './packRun.ts';

const to = `${import.meta.dirname}/../public/rooms`;
const status = liveStatus();
if (!status.ais.length) throw new Error('no rooms to export');
rmSync(to, { recursive: true, force: true });
mkdirSync(`${to}/view`, { recursive: true });
writeFileSync(`${to}/status.json`, JSON.stringify(status));
writeFileSync(`${to}/model.json`, rawFile('model.json'));
for (const { name } of status.ais) writeFileSync(`${to}/view/${name}.json`, rawFile(`${name}/view.json`));
console.log(`${status.ais.length} AIs, ${status.ais.filter((a) => a.finished).length} of them finished`);
