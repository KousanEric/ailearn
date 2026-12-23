// What happens during practice, one line per test:  node scripts/pilot.ts runs/pilot-rl [ai]
import { readFileSync, readdirSync } from 'node:fs';

const [root = 'runs/rooms', only = ''] = process.argv.slice(2);
for (const name of readdirSync(root).filter((n) => n.includes('-s') && n.includes(only))) {
  console.log(name);
  let g: Record<string, any> = {};
  for (const line of readFileSync(`${root}/${name}/log.jsonl`, 'utf8').split('\n').filter(Boolean)) {
    const r = JSON.parse(line);
    if (r.type === 'generation') g = r;
    if (r.type !== 'test') continue;
    const p = g['parts'] ?? {};
    const part = ['alive', 'lift', 'balance', 'jerk'].map((k) => `${k} ${(p[k] ?? 0).toFixed(2)}`).join('  ');
    console.log(`  ${r.simHours.toFixed(2)} h  passed ${String(r.passed).padStart(2)}  hold ${r.median.toFixed(1)} (best ever ${r.best.toFixed(1)})  | practice: score ${(g['mean'] ?? 0).toFixed(1)}  ${part}  | ends: ${Object.entries(r.failed).map(([k, v]) => `${k} ${v}`).join(', ') || 'time up'}  ${g['thinkingSeconds'] ?? 0} s`);
  }
}
