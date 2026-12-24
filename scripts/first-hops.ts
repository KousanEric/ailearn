// "The first ten hops in a row": looks through the stored brains of the hopping duel, oldest first.
//   node scripts/first-hops.ts runs/duel-basics-1
// Every brain does its 20 tests again. They have fixed starts, so they are exactly the ones it was tested with.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import loadMujoco from '@mujoco/mujoco';
import type { LevelId } from '../src/sim/judge.ts';
import { TASKS, worldHash } from '../src/train/config.ts';
import { TEST_SEEDS } from '../src/train/es.ts';
import { decodeFloats } from '../src/train/exported.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

const HOPS = 10;
const [root = ''] = process.argv.slice(2);
const worker = new RolloutWorker(await loadMujoco());
const found: Record<string, { level: LevelId; generation: number; seed: number; hops: number }> = {};
for (const ai of readdirSync(root).filter((n) => /^\w+-s\d+$/.test(n)).sort()) {
  search: for (const level of [2, 3, 4] as const) {
    const dir = `${root}/${ai}-level${level}`;
    if (!existsSync(`${dir}/config.json`)) break;
    if (JSON.parse(readFileSync(`${dir}/config.json`, 'utf8')).world !== worldHash('duel', level)) throw new Error(`${ai} was trained with other rules`);
    const generations = readdirSync(dir).flatMap((f) => f.match(/^gen-(\d+)\.json$/)?.[1] ?? []).map(Number).sort((a, b) => a - b);
    for (const generation of generations) {
      const c = JSON.parse(readFileSync(`${dir}/gen-${generation}.json`, 'utf8'));
      const { results } = worker.run({ ...TASKS.duel[level]!, id: 0, params: decodeFloats(c.params), norm: { mean: decodeFloats(c.mean), scale: decodeFloats(c.scale) }, kind: { test: { seeds: [...TEST_SEEDS] } } });
      const best = results.find((r) => r.facts['streak']! >= HOPS);
      if (!best) continue;
      found[ai] = { level, generation, seed: best.seed, hops: best.facts['streak']! };
      break search;
    }
  }
  console.log(ai, found[ai] ?? 'not yet');
}
writeFileSync(`${root}/first-hops.json`, JSON.stringify(found, null, 1));
