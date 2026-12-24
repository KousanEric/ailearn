// Keeps a weak charger from emptying the battery during long training (macOS):
//   node scripts/guard.ts <file with the trainer's process number> [pause below %] [go on above %] [shortest pause, minutes]
// Freezes the trainer while the battery is low and wakes it up later. Nothing is lost while it is frozen.
// An old battery reads far too low under load and jumps back up at once when the load stops. So a pause
// lasts at least ten minutes: long enough to charge a little, instead of stopping and starting every minute.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [file = '', low = '20', high = '40', rest = '10'] = process.argv.slice(2);
const pid = Number(readFileSync(file, 'utf8'));
const command = (): string => {
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' });
  } catch {
    return '';
  }
};
if (!command().includes('scripts/rooms.ts')) throw new Error(`process ${pid} is not a trainer`);
// The display driver of this computer has crashed while switching the screen off, so keep it on.
spawn('caffeinate', ['-di', '-w', String(pid)], { stdio: 'ignore' });
// Already frozen by an earlier guard? Then go on from there.
let frozen = execFileSync('ps', ['-p', String(pid), '-o', 'stat='], { encoding: 'utf8' }).startsWith('T');
let since = -Infinity; // when the pause began
const say = (text: string): void => console.log(`${new Date().toLocaleTimeString('en', { hour12: false })}  ${text}`);
const look = (): void => {
  if (!command().includes('scripts/rooms.ts')) return say('training is over');
  const charge = Number(/(\d+)%/.exec(execFileSync('pmset', ['-g', 'batt'], { encoding: 'utf8' }))?.[1] ?? 100);
  if (!frozen && charge < Number(low)) {
    process.kill(pid, 'SIGSTOP');
    frozen = true;
    since = Date.now();
    say(`battery ${charge}%: training paused`);
  } else if (frozen && charge >= Number(high) && Date.now() - since >= Number(rest) * 60000) {
    process.kill(pid, 'SIGCONT');
    frozen = false;
    say(`battery ${charge}%: training goes on`);
  }
  setTimeout(look, 30000);
};
process.on('exit', () => frozen && process.kill(pid, 'SIGCONT'));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit());
look();
