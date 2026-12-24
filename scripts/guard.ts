// Lets long training run on a charger that is too weak for it (macOS):
//   node scripts/guard.ts <file with the trainer's process number> [stop below %] [go on above %]
// Every four seconds the trainer works for a part of the time and rests for the rest. Once a minute that
// part grows if the battery is charging and shrinks if it is being emptied, so the training uses what the
// charger can spare and no more. Freezing a process loses nothing and changes no result.
// Below the lower limit it rests completely: an old battery can fall from 24% to 2% within a minute.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [file = '', low = '30', high = '34'] = process.argv.slice(2);
const CYCLE = 4000;
const pid = Number(readFileSync(file, 'utf8'));
const ask = (program: string, ...args: string[]): string => {
  try {
    return execFileSync(program, args, { encoding: 'utf8' });
  } catch {
    return '';
  }
};
const training = (): boolean => ask('ps', '-p', String(pid), '-o', 'command=').includes('scripts/rooms.ts');
if (!training()) throw new Error(`process ${pid} is not a trainer`);
// The display driver of this computer has crashed while switching the screen off, so keep it on.
spawn('caffeinate', ['-di', '-w', String(pid)], { stdio: 'ignore' });

const say = (text: string): void => console.log(`${new Date().toLocaleTimeString('en', { hour12: false })}  ${text}`);
const signal = (s: 'SIGSTOP' | 'SIGCONT'): void => {
  try {
    process.kill(pid, s);
  } catch {
    /* it has just ended */
  }
};
/** Milliamperes into the battery (+) or out of it (-), and its charge. */
function battery(): { flow: number; charge: number } {
  const text = ask('ioreg', '-rn', 'AppleSmartBattery');
  const flow = Number(BigInt.asIntN(64, BigInt(/"Amperage" = (\d+)/.exec(text)?.[1] ?? 0)));
  return { flow, charge: Number(/(\d+)%/.exec(ask('pmset', '-g', 'batt'))?.[1] ?? 100) };
}

let part = 0.3;
let resting = battery().charge < Number(low);
let minutes = 0;
function plan(): void {
  if (!training()) {
    say('training is over');
    process.exit();
  }
  const { flow, charge } = battery();
  if (charge < Number(low) || (resting && charge < Number(high))) {
    if (!resting) say(`battery ${charge}%: training rests`);
    resting = true;
    part = 0.3;
  } else {
    if (resting) say(`battery ${charge}%: training goes on`);
    else if (flow < 0) part = Math.max(0.1, part - 0.1);
    else if (flow > 100) part = Math.min(1, part + 0.1);
    resting = false;
  }
  if (minutes++ % 10 === 0) say(`battery ${charge}%, ${flow} mA, training ${resting ? 0 : Math.round(part * 100)}% of the time`);
}
function cycle(): void {
  if (!resting) signal('SIGCONT');
  setTimeout(() => part < 1 && signal('SIGSTOP'), CYCLE * part);
}
process.on('exit', () => signal('SIGCONT'));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit());
signal('SIGSTOP');
plan();
cycle();
setInterval(plan, 60000);
setInterval(cycle, CYCLE);
