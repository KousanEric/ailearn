import loadMujoco from '@mujoco/mujoco';
import { describe, expect, test } from 'vitest';
import type { Actor } from '../src/sim/attempt.ts';
import { DUEL_BRAIN, DuelAttempts, GOAL_SENSES, HopAttempts, OPPONENT_SENSES } from '../src/sim/duelAttempt.ts';
import { DUEL_MOVES } from '../src/sim/duelSim.ts';
import { Policy } from '../src/sim/policy.ts';
import { ALGORITHMS, ALGORITHM_IDS, type AlgorithmId, type Mind } from '../src/train/algorithms/index.ts';
import { TASKS, duelTask } from '../src/train/config.ts';
import { normFrom } from '../src/train/es.ts';
import { brainMeets, meetOpponents } from '../src/train/meetOpponents.ts';

const [FROM, TO] = OPPONENT_SENSES;
const about = (i: number): boolean => i >= FROM && i < TO;
/** Somebody who has practised alone for 1000 moments: the senses about the opponent were always zero. */
function alone(id: AlgorithmId): Mind {
  const mind = ALGORITHMS[id].start(3, DUEL_BRAIN);
  const { obs } = DUEL_BRAIN;
  mind.obsStats = Float64Array.from({ length: 2 * obs + 1 }, (_, i) => (i === 2 * obs ? 1000 : about(i % obs) ? 0 : i < obs ? 100 : 500));
  mind.norm = normFrom(mind.obsStats, mind.shape.least);
  return mind;
}
const seen = (opponent: number): Float64Array => Float64Array.from({ length: DUEL_BRAIN.obs }, (_, i) => (about(i) ? opponent * (1 + (i % 3)) : 0.3 * Math.sin(i)));
const answer = (m: Pick<Mind, 'params' | 'norm'>, opponent: number): number[] => [...new Policy(m.params, m.norm, DUEL_BRAIN).act(seen(opponent))];

describe('the first duel after the basics', () => {
  test('without this step the sight of an opponent changes every movement', () => {
    const mind = alone('ppo');
    expect(mind.norm.scale[FROM]).toBeCloseTo(100, 6);
    const [a, b] = [answer(mind, 0), answer(mind, 0.4)];
    expect(Math.max(...a.map((x, i) => Math.abs(x - b[i]!)))).toBeGreaterThan(0.05);
  });
  test('somebody who learned the basics before D-087 keeps the sizes it learned with', () => {
    const { least: _, ...old } = DUEL_BRAIN;
    const mind = { ...alone('ppo'), shape: old };
    mind.obsStats[DUEL_BRAIN.obs + GOAL_SENSES[0]] = 110; // the marks had varied by 0.32 m, less than the 1 m of today
    mind.norm = normFrom(mind.obsStats);
    const before = answer(mind, 0);
    expect(mind.norm.scale[GOAL_SENSES[0]]).toBeGreaterThan(3);
    expect(answer(meetOpponents(mind, OPPONENT_SENSES), 0)).toEqual(before);
  });
  for (const id of ALGORITHM_IDS)
    test(`${id}: moves exactly as it did alone, and can still learn what the opponent means`, () => {
      const mind = alone(id);
      const before = answer(mind, 0);
      const others = [...mind.norm.scale].filter((_, i) => !about(i));
      const same = meetOpponents(mind, OPPONENT_SENSES);
      expect(same).toBe(mind);
      expect(answer(mind, 0)).toEqual(before);
      expect(answer(mind, 0.4)).toEqual(before);
      expect([...mind.norm.scale].filter((_, i) => !about(i))).toEqual(others);
      for (let i = FROM; i < TO; i++) expect([mind.norm.mean[i], mind.norm.scale[i]]).toEqual([0, expect.closeTo(1, 3)]);
      // Every network: no connections from these senses, all other connections untouched.
      const fresh = alone(id) as unknown as Record<string, unknown>;
      const { obs, hidden, moves } = DUEL_BRAIN;
      const nets: [string, number, number][] = [['params', obs, hidden], ['actor', obs, hidden], ['calmActor', obs, hidden], ['coach', obs, 2 * hidden], ['coaches', obs + moves, 2 * hidden], ['calmCoaches', obs + moves, 2 * hidden], ['predictors', obs + moves, 4 * hidden]];
      for (const [name, inputs, cells] of nets) {
        const list = (x: unknown): ArrayLike<number>[] => (x === undefined ? [] : Array.isArray(x) ? (x as ArrayLike<number>[]) : [x as ArrayLike<number>]);
        const was = list(fresh[name]);
        list((mind as unknown as Record<string, unknown>)[name]).forEach((net, k) => {
          let wrong = 0;
          for (let i = 0; i < net.length; i++) {
            const first = i < cells * (inputs + 1) && about(i % (inputs + 1));
            if (first ? net[i] !== 0 : net[i] !== was[k]![i]) wrong++;
          }
          expect([name, k, wrong]).toEqual([name, k, 0]);
        });
      }
    });
  test('no network of any way of practising is forgotten', () => {
    // If somebody adds a network to an algorithm, this list and meetOpponents have to know it.
    const known = new Set(['params', 'adamM', 'adamV', 'obsStats', 'actor', 'calmActor', 'logSigma', 'coach', 'coaches', 'calmCoaches', 'logAlpha', 'predictors', 'change']);
    for (const id of ALGORITHM_IDS)
      for (const [name, x] of Object.entries(ALGORITHMS[id].start(1, DUEL_BRAIN)))
        if (ArrayBuffer.isView(x) || (Array.isArray(x) && ArrayBuffer.isView(x[0]))) expect(known.has(name), `${id}: ${name}`).toBe(true);
  });
  test('a stored brain that is only tested gets the same treatment', () => {
    const mind = alone('td3');
    const stored = brainMeets(mind.params, mind.norm, DUEL_BRAIN, OPPONENT_SENSES);
    const before = answer(mind, 0);
    expect(answer(stored, 0.4)).toEqual(before);
    expect(stored.params).toEqual(meetOpponents(mind, OPPONENT_SENSES).params);
  });
});

test('these really are the senses about the opponent, and only these are zero for somebody alone', async () => {
  const mj = await loadMujoco();
  const watcher = (): { actor: Actor; ever: Set<number> } => {
    const ever = new Set<number>();
    const actor: Actor = {
      act: (o) => {
        o.forEach((x, i) => x !== 0 && ever.add(i));
        return new Float64Array(DUEL_MOVES).map((_, i) => 0.3 * Math.sin(i + ever.size));
      },
    };
    return { actor, ever };
  };
  const [single, pair] = [watcher(), watcher()];
  new HopAttempts(mj).run([single.actor], 3, { level: 3, weights: TASKS.duel[3]!.weights, free: true, help: 0.2 });
  new DuelAttempts(mj).run([pair.actor], 3, { level: 4, weights: duelTask(0, []).weights, free: true, opponent: watcher().actor });
  const senses = Array.from({ length: TO - FROM }, (_, i) => FROM + i);
  expect(senses.filter((i) => single.ever.has(i))).toEqual([]);
  expect(senses.filter((i) => pair.ever.has(i))).toEqual(senses);
  expect(Array.from({ length: DUEL_BRAIN.obs }, (_, i) => i).filter((i) => !about(i) && !single.ever.has(i))).toEqual([]);
});
