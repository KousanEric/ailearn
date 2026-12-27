// The answer of the controlled test of D-120, by the rule that was written down before the results were there.
//   node scripts/step-up-result.ts <folder with the files of the branch results/step-up-1>
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { type Tested, blame, comparable, passedAfterFirst } from '../src/train/stepUp.ts';

const folder = process.argv[2] ?? '';
const WAYS = ['sling-empty', 'sling-kept', 'free-empty', 'free-kept'] as const;
const read = (name: string): Tested[] | null => {
  const file = `${folder}/${name}.jsonl`;
  if (!existsSync(file)) return null;
  const rows = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Tested & { type: string });
  return rows.filter((r) => r.type === 'test');
};

const ais = [...new Set(readdirSync(folder).flatMap((f) => /^([a-z0-9]+-s\d+)-/.exec(f)?.[1] ?? []))].sort();
const counts = new Map<string, Record<string, number | null>>();
let worthless = false;
for (const ai of ais) {
  const cloud = read(`${ai}-cloud`);
  const ours = read(`${ai}-sling-empty`);
  const same = !!cloud && !!ours && comparable(ours, cloud);
  worthless ||= !same;
  console.log(`\n${ai}: the first way ${same ? 'came out exactly like the training in the cloud' : 'is DIFFERENT from the training in the cloud'}`);
  const row: Record<string, number | null> = {};
  for (const way of WAYS) {
    const tests = read(`${ai}-${way}`);
    if (!tests) continue;
    row[way] = passedAfterFirst(tests);
    console.log(`  ${way.padEnd(12)} ${String(row[way] ?? 'not finished').padStart(4)} of 160   ${tests.map((t) => t.passed).join(' ')}`);
  }
  counts.set(ai, row);
}
if (worthless) console.log('\nAt least one AI does not match. By the rule this test is worth nothing until we know why.');
const learners = [...counts].filter(([ai]) => /^(sac|td3)-/.test(ai)).map(([, row]) => row);
for (const [suspect, without] of [['the sling', 'free-empty'], ['the empty notebook', 'sling-kept']] as const) console.log(`\n${suspect}: ${blame(learners, without)}`);
