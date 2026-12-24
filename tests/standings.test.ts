import { expect, test } from 'vitest';
import type { AlgorithmId } from '../src/train/algorithms/index.ts';
import type { LiveAi } from '../src/train/exported.ts';
import { order } from '../src/ui/standings.ts';

const room = (strategy: AlgorithmId, hours: (number | null)[], hold = 0): LiveAi[] =>
  hours.map((h) => ({ strategy, finished: true, learnedAt: h === null ? null : 7, tests: [{ generation: 7, simHours: h ?? 36, median: hold }] }) as unknown as LiveAi);

test('first how many have learned it, then how soon, then how well the last test went; the control group is last', () => {
  const ais = [...room('luck', [null, null, null], 9), ...room('es', [30, 31, 32]), ...room('ppo', [10, 11, 12]), ...room('td3', [1, 2, null]), ...room('sac', [null, null, null], 2), ...room('mbpo', [null, null, null], 5)];
  expect(order(['luck', 'es', 'ppo', 'td3', 'sac', 'mbpo'], ais)).toEqual(['ppo', 'es', 'td3', 'mbpo', 'sac', 'luck']);
});
