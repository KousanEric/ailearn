import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import loadMujoco from '@mujoco/mujoco';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { DuelTrainee } from '../scripts/duel-trainee.ts';
import type { AiSpec } from '../scripts/trainee.ts';
import { DUEL_BRAIN } from '../src/sim/duelAttempt.ts';
import { ALGORITHMS } from '../src/train/algorithms/index.ts';
import { type DuelSnapshot, MATCHES, type OfficialRow, beginner } from '../src/train/duellist.ts';
import { decodeFloats } from '../src/train/exported.ts';
import type { RunJobs } from '../src/train/learner.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

const root = mkdtempSync(join(tmpdir(), 'duels-'));
const spec: AiSpec = { root, event: 'duel', algorithm: 'ppo', seed: 7, budget: 30_000, level: 4, duel: true };
const dir = `${root}/ppo-s7-duel`;
let run: RunJobs;
beforeAll(async () => {
  const worker = new RolloutWorker(await loadMujoco());
  run = async (jobs) => jobs.map((job, id) => worker.run({ ...job, id }));
  // Somebody who has just learned the basics, as far as the files are concerned.
  mkdirSync(`${root}/ppo-s7-level4`);
  const mind = ALGORITHMS.ppo.start(7, DUEL_BRAIN);
  mind.round = 500;
  writeFileSync(`${root}/ppo-s7-level4/state.bin`, serialize({ mind, counters: {}, thinking: 0 }));
});
afterAll(() => rmSync(root, { recursive: true }));
const officials = (): OfficialRow[] =>
  readFileSync(`${dir}/log.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as OfficialRow).filter((r) => r.type === 'official');
const state = (): DuelSnapshot & { thinking: number } => deserialize(readFileSync(`${dir}/state.bin`)) as DuelSnapshot & { thinking: number };

test('first an official test against generation 0, and every match is written down', async () => {
  const ai = new DuelTrainee(spec);
  expect(await ai.untilTested(run)).toMatch(/against generation 0, round 500/);
  const [row, ...others] = officials();
  expect(others).toEqual([]);
  expect(row!.matches).toHaveLength(MATCHES - row!.void);
  expect(row!.matches.filter((m) => m.place === 0)).toHaveLength(MATCHES / 2);
  for (const m of row!.matches) {
    expect(m.opponent).toBe(0);
    expect(m.points === 1 ? m.other : m.points === 0 ? m.lost : 'a draw').not.toBeNull();
    expect(m.how === null).toBe(m.points === 0.5);
  }
  expect(readdirSync(dir).sort()).toEqual(['config.json', 'gen-0.json', 'gen-500.json', 'log.jsonl', 'state.bin', 'view.json']);
  expect(decodeFloats(JSON.parse(readFileSync(`${dir}/gen-0.json`, 'utf8')).params)).toEqual(beginner().params);
  expect(JSON.parse(readFileSync(`${dir}/view.json`, 'utf8')).matches).toHaveLength(1);
});
test('then practice, the next test meets both earlier selves, and it ends when the time is up', async () => {
  const before = state();
  before.counters.nextTest = 20_000; // so that this test does not take an hour of practice
  writeFileSync(`${dir}/state.bin`, serialize(before));
  // The computer stopped after a later test was written down, but before it was saved: the line is dropped.
  writeFileSync(`${dir}/log.jsonl`, `${readFileSync(`${dir}/log.jsonl`, 'utf8')}${JSON.stringify({ ...officials()[0], generation: 900 })}\n`);
  const ai = new DuelTrainee(spec);
  expect(officials()).toHaveLength(1);
  while (!ai.duellist.finished) {
    await ai.untilTested(run);
    if (!ai.duellist.finished) ai.duellist.snapshot.counters.nextTest = 30_000;
  }
  const second = officials()[1]!;
  expect(second.generation).toBeGreaterThan(500);
  expect(second.against.map((a) => a.generation)).toEqual([0, 500]);
  expect(second.practised).toBeGreaterThan(0);
  expect(JSON.parse(readFileSync(`${dir}/view.json`, 'utf8')).matches).toHaveLength(2);
  expect(new DuelTrainee(spec).duellist.finished).toBe(true);
}, 180_000); // real practice and two real tests: 30 s, and longer on a busy laptop
