// Some senses mean nothing at the first levels. On the day they wake up, they must not drown everything that was learned (D-087).
import loadMujoco from '@mujoco/mujoco';
import { describe, expect, it } from 'vitest';
import type { Actor } from '../src/sim/attempt.ts';
import { GOAL_SENSES } from '../src/sim/duelAttempt.ts';
import { EVENTS, EVENT_IDS, type EventId } from '../src/sim/events.ts';
import type { LevelId } from '../src/sim/judge.ts';
import { Policy } from '../src/sim/policy.ts';
import { ALGORITHMS, ALGORITHM_IDS } from '../src/train/algorithms/index.ts';
import { TASKS } from '../src/train/config.ts';
import { normFrom } from '../src/train/es.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

const mj = await loadMujoco();
const gym = new RolloutWorker(mj);
const GOAL = [GOAL_SENSES[0], GOAL_SENSES[1] - 1] as const;
/** What untrained brains see at one level: the sums, and the furthest every sense gets from zero. */
function watch(event: EventId, level: LevelId): { sums: Float64Array; furthest: Float64Array } {
  const { brain, open } = EVENTS[event];
  const world = open(mj);
  const sums = new Float64Array(2 * brain.obs + 1);
  const furthest = new Float64Array(brain.obs);
  for (let s = 0; s < 6; s++) {
    const { params, norm } = ALGORITHMS.ppo.start(s, brain);
    const p = new Policy(params, norm, brain);
    const eye: Actor = { act: (o) => (o.forEach((x, i) => (furthest[i] = Math.max(furthest[i]!, Math.abs(x)))), p.act(o)) };
    world.run(Array.from({ length: world.people }, () => eye), 1000 + s, { level, weights: TASKS[event][level]!.weights, free: true, obsStats: sums });
  }
  return { sums, furthest };
}

describe('senses that wake up at a later level', () => {
  // The levels before, and the one at which something new has to be watched.
  it.each([['duel', [1, 2], 3], ['roll', [1], 2], ['roll', [1], 3], ['toss', [1, 2], 3]] as const)('%s: after levels %s nothing new is too loud at level %i', (event, before, now) => {
    const { least, obs } = EVENTS[event].brain;
    const sums = new Float64Array(2 * obs + 1);
    for (const level of before) watch(event, level).sums.forEach((x, i) => (sums[i]! += x));
    const { furthest } = watch(event, now);
    const [plain, careful] = [normFrom(sums), normFrom(sums, least)];
    const woken = Object.keys(least!).map(Number);
    // Untrained people who fall at once can make the log go faster than this, but not within the first moments.
    const loud = (scale: Float32Array): number => Math.max(...woken.map((i) => furthest[i]! * scale[i]!));
    expect(loud(plain.scale)).toBeGreaterThan(5); // more than a brain can read: this is what went wrong
    for (const i of woken) expect(careful.scale[i]).toBeCloseTo(1 / least![i]!, 5);
    // All other senses are read exactly as before.
    for (let i = 0; i < obs; i++) if (!woken.includes(i)) expect(careful.scale[i]).toBe(plain.scale[i]);
  });

  it('a sense that varies more than that is divided by how much it really varies', () => {
    const sums = Float64Array.of(0, 0, 100 * 9, 100 * 0.04, 100); // two senses: spread 3 and 0.2
    expect(normFrom(sums, { 0: 1, 1: 1 }).scale[0]).toBeCloseTo(1 / 3, 4);
    expect(normFrom(sums, { 0: 1, 1: 1 }).scale[1]).toBe(1);
  });

  // Pure luck never learns how much its senses vary.
  it.each(ALGORITHM_IDS.filter((x) => x !== 'luck'))('%s follows the rule in real practice', (id) => {
    const task = TASKS.duel[1]!;
    const way = ALGORITHMS[id];
    const mind = way.start(3, EVENTS.duel.brain);
    for (let round = 0; round < 2; round++) way.learn(mind, 3, way.plan(mind, 3, task).map((job, i) => gym.run({ ...job, id: i })));
    for (const i of GOAL) expect(mind.norm.scale[i]).toBe(1);
    expect(normFrom(mind.obsStats).scale[GOAL[0]]).toBeGreaterThan(10); // without the rule
  });

  it('chair, backs and race are as they were', () => {
    for (const e of EVENT_IDS) expect(EVENTS[e].brain.least === undefined).toBe(['chair', 'backs', 'race'].includes(e));
  });
});
