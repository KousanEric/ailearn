// The answer of the controlled test of D-123, by the rule that was written down before the results were there.
//   node scripts/step-up-race-result.ts <folder with the files of the branch results/step-up-2>
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { EVENTS } from '../src/sim/events.ts';
import { type LevelId, levelAt } from '../src/sim/judge.ts';
import { type RaceHours, type RacePair, type Tested, comparable, heldBack, howFar, lastHour } from '../src/train/stepUp.ts';

const folder = process.argv[2] ?? '';
/** The first three tests (half an hour of practice) are repeated with the sling, to see that we really start where the cloud did. */
const CHECKED = 3;

interface Practice {
  tests: Tested[];
  /** Hours of practice after which the exam was passed. null: not in the time that it had. */
  learnedAt: number | null;
  hours: number;
}
/** Reads our own lines and the ones of the training in the cloud. */
function read(name: string): Practice | null {
  const file = `${folder}/${name}.jsonl`;
  if (!existsSync(file)) return null;
  const rows = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Tested & { type: string; hours?: number; simHours?: number });
  const tests = rows.filter((r) => r.type === 'test');
  const hours = (r?: { hours?: number; simHours?: number }): number => r?.hours ?? r?.simHours ?? 0;
  const exam = rows.find((r) => r.type === 'exam' && r.passed >= 80);
  // An exam belongs to the test right before it.
  const at = exam ? hours(tests.findLast((t) => t.generation === exam.generation)) : null;
  return { tests, learnedAt: at, hours: hours(tests.at(-1)) };
}

const found = readdirSync(folder)
  .filter((f) => f.endsWith('-free.jsonl'))
  .map((f) => /^([a-z0-9]+)-s(\d+)-level(\d)/.exec(f)!);
found.sort((a, b) => Number(a[3]) - Number(b[3]) || a[0].localeCompare(b[0]));
const pairs: RacePair[] = [];
const hours = new Map<string, RaceHours>();
let worthless = false;
for (const [name, way = '', seed, no] of found) {
  const [free, cloud, check] = [read(`${name}-free`)!, read(`${name}-cloud`)!, read(`${name}-check`)];
  // Who learned a level at once has only two tests in the cloud.
  const same = !!check && comparable(check.tests, cloud.tests, Math.min(CHECKED, cloud.tests.length));
  worthless ||= !same;
  const goal = levelAt(EVENTS.race.goal, Number(no) as LevelId);
  const until = lastHour(way);
  const far = { with: howFar(cloud.tests, until, goal, cloud.learnedAt), without: howFar(free.tests, until, goal, free.learnedAt) };
  const show = (x: number | null): string => (x === null ? '  -  ' : x.toFixed(2).padStart(5));
  const learned = (p: Practice): string => (p.learnedAt === null ? `not in ${p.hours.toFixed(1)} h` : `after ${p.learnedAt.toFixed(1)} h`);
  console.log(`${name!.padEnd(16)} ${same ? 'same start' : 'DIFFERENT START'}  hours ${until - 2} to ${until}: ${show(far.without)} of ${goal} without the sling, ${show(far.with)} with it   learned ${learned(free)} without, ${learned(cloud)} with`);
  if (no === '2') pairs.push({ far });
  if (way === 'ppo') {
    const sum = hours.get(seed!) ?? { with: 0, without: 0 };
    hours.set(seed!, { with: sum.with + (cloud.learnedAt ?? Infinity), without: sum.without + (free.learnedAt ?? Infinity) });
  }
}
console.log('\nPPO, hours for levels 2 to 5 together:');
for (const [seed, h] of hours) console.log(`  PPO ${seed}: ${h.without.toFixed(1)} without the sling, ${h.with.toFixed(1)} with it`);
if (worthless) console.log('\nAt least one AI did not start like the cloud. By the rule this test is worth nothing until we know why.');
const { further, of, quicker, answer } = heldBack(pairs, [...hours.values()]);
console.log(`\nLevel 2: ${further} of ${of} AIs got further without the sling (18 of 25 are needed). PPO: ${quicker} of 5 teams needed less practice.`);
console.log(`Does the sling hold them back in the race? ${answer}`);
