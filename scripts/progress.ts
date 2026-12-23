// Prints a short summary of training runs:  node scripts/progress.ts pilot2-s1 [more runs]
import { readFileSync } from 'node:fs';

for (const run of process.argv.slice(2)) {
  const rows = readFileSync(`runs/${run}/log.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const gens = rows.filter((r) => r.type === 'generation');
  console.log(`\n${run}: generation ${gens.at(-1)?.generation ?? 0}`);
  for (const r of rows) {
    if (r.type === 'test') {
      const g = gens.find((x) => x.generation === Math.max(1, r.generation));
      const p = g ? Object.entries(g.parts).map(([k, v]) => `${k} ${(v as number).toFixed(2)}`).join(' ') : '';
      console.log(`  gen ${String(r.generation).padStart(3)}  ${r.passed}/20  median ${r.median.toFixed(1)} s  best ${r.best.toFixed(1)} s  feet ${(r.feetLoad * 100).toFixed(0)}%  ${JSON.stringify(r.failed)}  score ${g?.mean.toFixed(2)}  [${p}]  ${r.minutes.toFixed(1)} min`);
    } else if (r.type === 'exam') console.log(`  gen ${r.generation}  EXAM ${r.passed}/100 on new seeds`);
    else if (r.type === 'end') console.log(`  finished: ${r.learnedAt === null ? 'not learned' : `learned at generation ${r.learnedAt}`}`);
  }
}
