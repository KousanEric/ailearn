import { describe, expect, it } from 'vitest';
import type { AlgorithmId } from '../src/train/algorithms/index.ts';
import type { LiveAi } from '../src/train/exported.ts';
import { FINALS } from '../src/train/compare.ts';
import { answer } from '../src/ui/findings.ts';
import { EN, ZH } from '../src/ui/words.ts';

/** Ten AIs of one room, two of each kind: the hours each needed (null: not learned) and how long it held on in its last test. */
const room = (strategy: AlgorithmId, hours: (number | null)[], hold: number[], finished = true): LiveAi[] =>
  [...hours, ...hours].map((h, i) => ({ strategy, finished, learnedAt: h === null ? null : 7, tests: [{ generation: 7, simHours: h ?? 6, median: hold[i % 5] }] }) as unknown as LiveAi);
const none = [null, null, null, null, null];
const [chair, backs] = [FINALS.chair!, FINALS.backs!];
/** Five AIs of a final with levels: after how many hours each passed them. */
const climbers = (strategy: AlgorithmId, passed: number[][], finished = true): LiveAi[] => passed.map((p) => ({ strategy, finished, climb: { passed: p, hours: 36, level: 1 }, tests: [] }) as unknown as LiveAi);

describe('answers of the AIs', () => {
  it('says "no answer yet" until every AI has finished', () => {
    const ais = [...room('ppo', [1, 2, 3, 4, 5], [10, 10, 10, 10, 10]), ...room('es', none, [1, 1, 1, 1, 1], false)];
    expect(answer('H2', chair, ais, EN)).toBe('No answer yet. 10 of 20 AIs have finished practising.');
    expect(answer('H2', chair, ais.slice(0, 10), EN)).toContain('No answer yet');
    expect(answer('H2', chair, [], ZH)).toContain('还没有答案');
    // The first five of each room are done, the other five have not even begun: no peeking.
    const half = [...room('ppo', [1, 2, 3, 4, 5], [10, 10, 10, 10, 10]).slice(0, 5), ...room('es', none, [1, 1, 1, 1, 1]).slice(0, 5)];
    expect(answer('H2', chair, half, EN)).toBe('No answer yet. 10 of 20 AIs have finished practising.');
  });
  it('names the winner by the time to learn, either way round', () => {
    const fast = [1, 1.1, 1.2, 1.3, 1.4];
    const slow = [4, 4, null, null, 5];
    const ten = [10, 10, 10, 10, 10];
    expect(answer('H3', chair, [...room('sac', fast, ten), ...room('ppo', slow, ten)], EN)).toBe('Yes, clearly. "With a notebook" learned it sooner than "With a coach" in 100 of 100 pairs of AIs.');
    expect(answer('H3', chair, [...room('sac', slow, ten), ...room('ppo', fast, ten)], EN)).toBe('No, the other way round: "With a coach" did better than "With a notebook" in 100 of 100 pairs of AIs.');
  });
  it('uses the holding time if nobody learned it, and says so when nothing is clear', () => {
    const [low, high] = [[1, 1.1, 1.2, 1.3, 1.4], [5, 6, 7, 8, 9]];
    expect(answer('H4', chair, [...room('mbpo', none, high), ...room('sac', none, low)], EN)).toContain('Partly.');
    expect(answer('H5', chair, [...room('sac', none, [1, 9, 2, 8, 3]), ...room('td3', none, [2, 7, 3, 6, 4])], EN)).toContain('No clear difference');
  });
  it('counts how many ways of learning beat pure luck', () => {
    const better = [3, 4, 5, 6, 7];
    const luck = room('luck', none, [0, 0, 0, 0, 0]);
    const ais = [...luck, ...room('es', none, better), ...room('ppo', none, better), ...room('td3', none, better), ...room('mbpo', none, better), ...room('sac', none, [0, 0, 0, 0, 0])];
    expect(answer('H1', chair, ais, EN)).toBe('4 of the 5 ways of learning clearly beat pure luck.');
  });
  it('answers by the highest level when there are several, with five AIs in a room', () => {
    const nobody = climbers('luck', [[], [], [], [], []]);
    const some = climbers('es', [[2], [2], [2], [2], []]);
    const good = climbers('ppo', [[1, 9], [3, 8], [5, 30], [1.5], [1.6]]);
    const others = (['grpo', 'td3', 'sac'] as const).map((id) => climbers(id, [[1], [1], [1], [1], [1]]));
    const ais = [...nobody, ...some, ...good, ...others.flat()];
    expect(answer('H1', backs, ais, EN)).toBe('4 of the 5 ways of learning clearly beat pure luck.');
    expect(answer('H2', backs, ais, EN)).toBe('Yes, clearly. "With a coach" got further than "Keep what worked", or just as far in less practice, in 25 of 25 pairs of AIs.');
    expect(answer('H5', backs, ais, EN)).toContain('No clear difference');
    expect(answer('H2', backs, [...nobody, ...some, ...climbers('ppo', [[1], [1], [1], [1], [1]], false)], EN)).toBe('No answer yet. 5 of 10 AIs have finished practising.');
  });
});
