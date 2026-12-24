import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { climbStatus, roomsStatus } from '../scripts/packRun.ts';
import type { AlgorithmId } from '../src/train/algorithms/index.ts';
import type { LiveAi } from '../src/train/exported.ts';
import { byHeight, higher, tournament } from '../src/train/compare.ts';
import { order, orderByHeight } from '../src/ui/standings.ts';

const room = (strategy: AlgorithmId, hours: (number | null)[], hold = 0): LiveAi[] =>
  hours.map((h) => ({ strategy, finished: true, learnedAt: h === null ? null : 7, tests: [{ generation: 7, simHours: h ?? 36, median: hold }] }) as unknown as LiveAi);

test('first how many have learned it, then how soon, then how well the last test went; the control group is last', () => {
  const ais = [...room('luck', [null, null, null], 9), ...room('es', [30, 31, 32]), ...room('ppo', [10, 11, 12]), ...room('td3', [1, 2, null]), ...room('sac', [null, null, null], 2), ...room('mbpo', [null, null, null], 5)];
  expect(order(['luck', 'es', 'ppo', 'td3', 'sac', 'mbpo'], ais)).toEqual(['ppo', 'es', 'td3', 'mbpo', 'sac', 'luck']);
});

const climber = (strategy: AlgorithmId, number: number, passed: number[]): LiveAi =>
  ({ strategy, number, finished: true, climb: { passed, hours: 60, level: Math.min(5, passed.length + 1) } }) as unknown as LiveAi;

test('events with several levels: a higher level beats a lower one, and at the same level fewer hours win', () => {
  const [two, twoSooner, one, none] = [climber('ppo', 1, [5, 30]), climber('sac', 1, [20, 29]), climber('td3', 1, [1]), climber('es', 1, [])];
  expect(higher(two, one)).toBe(true);
  expect(higher(one, two)).toBe(false);
  expect(higher(twoSooner, two)).toBe(true);
  expect(higher(one, none)).toBe(true);
  expect(higher(none, climber('es', 2, []))).toBe(false);
  expect(byHeight([none, one, two, twoSooner])).toEqual([twoSooner, two, one, none]);
});

test('every AI meets every AI of the other rooms; a tie is half a point, and all points together are the number of meetings', () => {
  const ais = [climber('ppo', 1, [5, 30]), climber('ppo', 2, []), climber('sac', 1, [6]), climber('sac', 2, []), climber('td3', 1, []), climber('td3', 2, [])];
  const points = tournament(['ppo', 'sac', 'td3'], ais);
  // ppo: 4 wins, then 3 ties and one loss. sac: 3 wins and a loss, then 3 ties and a loss. td3: 2 × (2 ties and 2 losses).
  expect(Object.fromEntries(points)).toEqual({ ppo: 5.5, sac: 4.5, td3: 2 });
  expect([...points.values()].reduce((a, b) => a + b)).toBe(12);
  expect(orderByHeight(['luck', 'td3', 'sac', 'ppo'], [...ais, climber('luck', 1, [1])])).toEqual(['ppo', 'sac', 'td3', 'luck']);
});

test('equal points: the room whose best AI got further comes first', () => {
  const ais = [climber('es', 1, [3]), climber('es', 2, [4]), climber('ppo', 1, [3, 9]), climber('ppo', 2, [])];
  expect(tournament(['es', 'ppo'], ais)).toEqual(new Map([['es', 2], ['ppo', 2]]));
  expect(orderByHeight(['es', 'ppo'], ais)).toEqual(['ppo', 'es']);
});

test('the climb of an AI is put together from the folders of its levels', () => {
  const root = mkdtempSync(join(tmpdir(), 'climb-'));
  try {
    const write = (name: string, hours: number, learnedAt: number | null, end = true): void => {
      mkdirSync(join(root, name));
      writeFileSync(join(root, name, 'config.json'), JSON.stringify({ event: 'race', budget: 60 * 3600 * 250 }));
      const rows = [{ type: 'generation', generation: 7, attempts: 100, simSteps: hours * 3600 * 250 }, ...(end ? [{ type: 'end', learnedAt, generation: 7 }] : [])];
      writeFileSync(join(root, name, 'log.jsonl'), rows.map((r) => JSON.stringify(r) + '\n').join(''));
    };
    write('ppo-s1', 4, 7);
    write('ppo-s1-level2', 30, 7);
    write('ppo-s1-level3', 10, null, false);
    write('sac-s1', 60, null);
    write('td3-s1', 5, 7);
    const { ais } = climbStatus(root, 5);
    expect(ais.map((a) => [a.name, a.finished, a.attempts, a.climb])).toEqual([
      ['ppo-s1-level3', false, 300, { passed: [4, 34], hours: 44, level: 3 }],
      ['sac-s1', true, 100, { passed: [], hours: 60, level: 1 }],
      ['td3-s1', false, 100, { passed: [5], hours: 5, level: 1 }], // on its way to level 2
    ]);
    expect(climbStatus(root, 1).ais.find((a) => a.name === 'td3-s1')!.finished).toBe(true); // the highest level there is
    expect(roomsStatus(root).ais).toEqual(ais);
  } finally {
    rmSync(root, { recursive: true });
  }
});
