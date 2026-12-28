import loadMujoco from '@mujoco/mujoco';
import { describe, expect, it } from 'vitest';
import { ALGORITHMS, ALGORITHM_IDS, type Mind } from '../src/train/algorithms/index.ts';
import { EVENTS, EVENT_IDS } from '../src/sim/events.ts';
import { TASKS, worldHash } from '../src/train/config.ts';
import { Learner, type RunJobs, graduated } from '../src/train/learner.ts';
import { RolloutWorker } from '../src/train/rollouts.ts';

describe('going on to the next level', () => {
  it('has different rules for every level', () => {
    expect(new Set([worldHash('chair', 1), worldHash('chair', 2), worldHash('chair', 3)]).size).toBe(3);
  });
  it('still has the physics and the rules that all the published brains were trained with', () => {
    // Whoever changes one of these on purpose makes every brain of that event useless.
    const now = Object.fromEntries(EVENT_IDS.map((e) => [e, Object.keys(EVENTS[e].goal).map((l) => worldHash(e, Number(l) as 1)).join(' ')]));
    expect(now).toEqual({
      chair: 'b9778720 463b925a 6d8c05b7',
      backs: '6de393c9 4cee56b9 ab14278b',
      race: 'ae6f5a5f b337890f 6ce15d46 200d06aa 78006400',
      duel: '1843ff89 afda2139 8f7143e1 5b2a43fe',
      roll: 'e126fe72 141f8fef ddded025 41ad24db 2f3b762b',
      toss: 'dc96f15c 2da1199d c475de6a 759c210d ef74a17a',
    });
  });
  it.each(ALGORITHM_IDS)('%s keeps its brain, starts its practice at zero and can go on', async (id) => {
    const worker = new RolloutWorker(await loadMujoco());
    const levels: number[] = [];
    const run: RunJobs = async (jobs) =>
      jobs.map((job, i) => {
        levels.push(job.level);
        return worker.run({ ...job, id: i });
      });
    const one = new Learner(ALGORITHMS[id], 1);
    await one.advance(run); // the first test
    await one.advance(run); // one round of practice
    const brain = Float32Array.from(one.snapshot.mind.params);
    const two = new Learner(ALGORITHMS[id], 1, Infinity, graduated(ALGORITHMS[id], one.snapshot.mind), TASKS.chair[2]);
    expect(two.snapshot.mind.params).toEqual(brain);
    expect(two.snapshot.counters.simSteps).toBe(0);
    expect(two.testDue).toBe(true);
    levels.length = 0;
    const test = await two.advance(run);
    expect(test.rows[0]?.type).toBe('test');
    const first = ALGORITHMS[id].plan(two.snapshot.mind, 1, TASKS.chair[2]);
    expect(JSON.stringify(first)).not.toContain('"random"'); // it is not a beginner any more
    await two.advance(run);
    expect(new Set(levels)).toEqual(new Set([2]));
    expect(two.snapshot.counters.simSteps).toBeGreaterThan(0);
  });
  it('where there is nothing new to learn, nobody goes back into the sling (D-122)', () => {
    const slings = (event: 'race' | 'duel' | 'roll') => Object.values(TASKS[event]).map((task) => (task.sling ? 1 : 0));
    expect(slings('duel')).toEqual([1, 1, 1, 0]); // level 4 is level 3 with pushes
    expect(slings('roll')).toEqual([1, 1, 1, 1, 0]); // level 5 is levels 3 and 4 together; in level 4 it is a slower motor
    expect(slings('race')).toEqual([1, 1, 1, 1, 1]); // not decided yet: D-123
  });
  it.each(['ppo', 'grpo'] as const)('%s varies its movements widely again at the next level, but not where it goes on with what it can do: in the duels and on a ramp', (id) => {
    const sizes = (mind: Mind): number[] => {
      const how = ALGORITHMS[id].vary!(mind);
      return how.kind === 'noise' ? how.sigma : [];
    };
    const learned = (): Mind => {
      const mind = ALGORITHMS[id].start(1) as Mind & { logSigma: Float64Array };
      mind.logSigma.fill(Math.log(0.04));
      return mind;
    };
    const first = sizes(ALGORITHMS[id].start(1));
    expect(sizes(graduated(ALGORITHMS[id], learned()).mind)).toEqual(first);
    for (const s of sizes(graduated(ALGORITHMS[id], learned(), true).mind)) expect(s).toBeCloseTo(0.04, 9);
  });
});
