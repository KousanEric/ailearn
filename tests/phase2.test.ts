import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { EVENT_IDS } from '../src/sim/events.ts';
import { LEVELS } from '../src/sim/judge.ts';
import { TASKS, worldHash } from '../src/train/config.ts';
import { Paused, dispatch } from '../src/train/dispatch.ts';
import { decodeFloats, encodeFloats } from '../src/train/exported.ts';
import { type TestPoint, addRow, emptyHistory, keptBrains, milestones, stuckFor } from '../src/train/history.ts';
import { Learner, type Row, type RunJobs, TEST_EVERY } from '../src/train/learner.ts';
import { RecordedSource } from '../src/train/source.ts';
import type { Job, JobResult } from '../src/train/rollouts.ts';
import { MemoryStore } from '../src/train/store.ts';
import { ALGORITHMS, ALGORITHM_IDS } from '../src/train/algorithms/index.ts';
import { OBS_SIZE } from '../src/sim/policy.ts';
import type { AttemptResult } from '../src/sim/attempt.ts';
import { axisOf, freest, joined } from '../src/ui/curve.ts';
import { EN, ZH } from '../src/ui/words.ts';

const point = (generation: number, passed: number, best: number): TestPoint => ({ generation, passed, of: 20, median: 0, best, simHours: 0 });
type Work = (job: Omit<Job, 'id'>) => Promise<JobResult>;
const jobs = (n: number): Omit<Job, 'id'>[] => Array.from({ length: n }, (_, i) => ({ level: i }) as unknown as Omit<Job, 'id'>);
const echo: Work = async (job) => ({ id: job.level, results: [], obsStats: [], traces: [] });

/** Stand-in for the physics, for testing the bookkeeping only. `hold` decides how long every attempt lasts. */
function fakeRun(hold: (seed: number) => number): RunJobs {
  const attempt = (seed: number, score: number): AttemptResult => {
    const seconds = hold(seed);
    return { seed, score, seconds, success: seconds >= LEVELS[1].holdSeconds, failed: null, physicsSteps: Math.ceil(TEST_EVERY / 640), // a test after every 10 rounds of 64
      parts: { alive: score, lift: 0, balance: 0, feetOff: 0, jerk: 0, effort: 0 }, frames: [], duration: seconds, facts: {} } as unknown as AttemptResult;
  };
  return async (list) =>
    list.map((job, id) =>
      'train' in job.kind
        ? { id, results: job.kind.train.samples.map((s) => attempt(s, s % 7)), obsStats: job.kind.train.samples.map(() => new Float64Array(2 * OBS_SIZE + 1)), traces: [] }
        : { id, results: ('test' in job.kind ? job.kind.test.seeds : []).map((s) => attempt(s, 0)), obsStats: [], traces: [] },
    );
}

describe('handing out work', () => {
  it('keeps the job order, however many workers there are', async () => {
    const slow: Work = async (job) => (await new Promise((r) => setTimeout(r, job.level % 3)), echo(job));
    for (const workers of [[echo], [slow, echo, slow]]) {
      expect((await dispatch(jobs(10), workers)).map((r) => r.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
  });
  it('gives nothing back when paused, even if started again at once', async () => {
    let paused = false;
    const pausing: Work = async (job) => ((paused = Number(job.level) === 3), echo(job));
    await expect(dispatch(jobs(10), [pausing], () => paused)).rejects.toThrow(Paused);
    let asked = 0;
    // Paused exactly once in the middle: the later "not paused" must not hide the missing jobs.
    await expect(dispatch(jobs(10), [echo], () => ++asked === 5)).rejects.toThrow(Paused);
  });
});

describe('Learner', () => {
  it('loses nothing when a generation is interrupted', async () => {
    const run = fakeRun(() => 0);
    const calm = new Learner(ALGORITHMS.es, 1);
    const shaken = new Learner(ALGORITHMS.es, 1);
    for (let i = 0; i < 13; i++) {
      await calm.advance(run);
      const before = shaken.snapshot;
      await expect(shaken.advance(async () => Promise.reject(new Paused()))).rejects.toThrow(Paused);
      expect(shaken.snapshot).toBe(before);
      await shaken.advance(run);
    }
    expect(shaken.snapshot).toEqual(calm.snapshot);
    expect(calm.generation).toBeGreaterThan(9);
  });
  it('continues from a stored copy as if nothing had happened', async () => {
    const run = fakeRun(() => 0);
    const whole = new Learner(ALGORITHMS.es, 2);
    for (let i = 0; i < 9; i++) await whole.advance(run);
    const half = new Learner(ALGORITHMS.es, 2);
    for (let i = 0; i < 4; i++) await half.advance(run);
    const rest = new Learner(ALGORITHMS.es, 2, Infinity, structuredClone(half.snapshot));
    for (let i = 0; i < 5; i++) await rest.advance(run);
    expect(rest.snapshot).toEqual(whole.snapshot);
  });
  it('says "learned" only after two good tests and an exam on 100 new starts', async () => {
    const examined: number[] = [];
    const good = fakeRun((seed) => (seed >= 1000000 && seed < 2 ** 31 && examined.push(seed), 10));
    const learner = new Learner(ALGORITHMS.es, 1);
    const rows: Row[] = [];
    while (!learner.finished) rows.push(...(await learner.advance(good)).rows);
    expect(rows.filter((r) => r.type === 'test')).toHaveLength(2);
    expect(new Set(examined).size).toBe(100);
    expect(rows.at(-1)).toMatchObject({ type: 'end', learnedAt: 10 });

    // Good on the 20 known starts, bad on new ones: not learned.
    const memorised = new Learner(ALGORITHMS.es, 1);
    const run = fakeRun((seed) => (seed >= 1000000 ? 0 : 10));
    for (let i = 0; i < 13; i++) await memorised.advance(run);
    expect(memorised.finished).toBe(false);
  });
});

describe('history and milestones', () => {
  it('reports only what the rows say', async () => {
    const h = emptyHistory();
    const learner = new Learner(ALGORITHMS.es, 1);
    for (let i = 0; i < 12; i++) for (const row of (await learner.advance(fakeRun(() => 2))).rows) addRow(h, row);
    expect(h).toMatchObject({ generation: 10, attempts: 640, finished: false, learnedAt: null });
    expect(h.tests.map((t) => t.generation)).toEqual([0, 10]);
  });
  it('tells each first time once, and that nothing got better', () => {
    const tests = [point(0, 0, 0.2), point(10, 0, 1.4), point(20, 0, 3.2), point(30, 2, 10), point(40, 1, 10), point(50, 16, 10), point(100, 9, 10)];
    expect(milestones({ tests, exams: [{ generation: 60, passed: 70, of: 100 }] })).toEqual([
      { kind: 'held', generation: 10, seconds: 1 },
      { kind: 'held', generation: 20, seconds: 3 },
      { kind: 'passed', generation: 30, passed: 2, of: 20 },
      { kind: 'passed', generation: 50, passed: 16, of: 20 },
      { kind: 'exam', generation: 60, passed: 70, of: 100, learned: false },
    ]);
    expect(stuckFor({ tests })).toBe(50);
    expect(stuckFor({ tests: [] })).toBe(0);
  });
});

describe('the axis of the curve', () => {
  it('begins where the level began, and never has more numbers than there is room for', () => {
    expect(axisOf(0, 0, 10)).toEqual({ begin: 0, end: 100, numbers: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100] });
    expect(axisOf(0, 645, 10).numbers).toEqual([0, 100, 200, 300, 400, 500, 600, 700]);
    expect(axisOf(890, 898, 10)).toEqual({ begin: 890, end: 898, numbers: [890, 891, 892, 893, 894, 895, 896, 897, 898] });
    expect(axisOf(9271, 39193, 10).numbers).toEqual([9271, 10000, 15000, 20000, 25000, 30000, 35000, 40000]);
    for (const [from, to, most] of [[0, 14027, 5], [12752, 36723, 4], [42, 564, 10], [7, 7, 1], [99, 101, 1]] as const) {
      const { begin, end, numbers } = axisOf(from, to, most);
      expect(begin).toBe(from);
      expect(end).toBeGreaterThanOrEqual(to);
      expect(end).toBeGreaterThan(begin);
      expect(numbers.length).toBeLessThanOrEqual(most + 1);
      expect(numbers.at(-1)).toBe(end);
    }
  });
});

describe('the labels of the exams', () => {
  it('share one label when they would overlap, and only then', () => {
    // A label is 100 wide, 20 more for every further exam, and begins to the right of the last exam of its group.
    const span = (g: number[]): [number, number] => [g.at(-1)! + 10, g.at(-1)! + 110 + 20 * (g.length - 1)];
    expect(joined([], span)).toEqual([]);
    expect(joined([50], span)).toEqual([[50]]);
    expect(joined([50, 200, 400], span)).toEqual([[50], [200], [400]]);
    expect(joined([388, 394, 441], span)).toEqual([[388, 394, 441]]);
    expect(joined([50, 300, 320, 440], span)).toEqual([[50], [300, 320, 440]]);
  });
  it('stand where the curve is not in their way', () => {
    const low = [[0, 80], [50, 78], [100, 80]] as const;
    const high = [[0, 80], [50, 30], [100, 40], [150, 25]] as const;
    expect(freest([40, 75, 20], 40, 160, low)).toBe(40);
    expect(freest([40, 75, 20], 60, 160, high)).toBe(75);
    expect(freest([40, 75, 20], 60, 160, [])).toBe(40);
  });
});

describe('a published run', () => {
  const tests = Array.from({ length: 200 }, (_, i) => point(10 * i, i === 87 ? 3 : i > 140 ? 17 : 0, 0.5));
  const exams = [{ generation: 1430, passed: 71, of: 100 }];
  it('keeps the first brain, the last, all that are worth telling about, and others evenly in between', () => {
    const kept = keptBrains({ tests, exams });
    expect(kept).toHaveLength(24);
    expect(kept).toEqual([...new Set(kept)].sort((a, b) => a - b));
    for (const g of [0, 870, 1410, 1430, 1990]) expect(kept).toContain(g);
    expect(Math.max(...kept.slice(1).map((g, i) => g - kept[i]!))).toBeLessThanOrEqual(150);
  });
  it('keeps everything if there is little, and nothing if there is nothing', () => {
    expect(keptBrains({ tests: tests.slice(0, 7), exams: [] })).toEqual([0, 10, 20, 30, 40, 50, 60]);
    expect(keptBrains({ tests: [], exams: [] })).toEqual([]);
  });
  describe('on the page', () => {
    afterEach(() => vi.unstubAllGlobals());
    const numbers = tests.map((t) => ({ ...t, seconds: null, attempts: t.generation * 64 }));
    const config = { event: 'chair', level: 1, weights: TASKS.chair[1].weights, testEvery: TEST_EVERY, runSeed: 1, world: worldHash('chair', 1), strategy: 'ppo', budget: null } as const;
    const open = (): RecordedSource => new RecordedSource({ name: 'chair-ppo-s1', config, tests: numbers, exams, brains: keptBrains({ tests, exams }) });
    it('has the numbers of every test, and the brains with exactly their own numbers', async () => {
      const asked: string[] = [];
      vi.stubGlobal('fetch', async (url: string) => (asked.push(url), new Response(JSON.stringify({ params: url, mean: '', scale: '' }))));
      const source = open();
      expect(source.history.tests).toHaveLength(200);
      expect(await source.checkpoint(870)).toMatchObject({ generation: 870, passed: 3, attempts: 870 * 64, params: './runs/chair-ppo-s1/870.json' });
      await source.checkpoint(870);
      expect(asked).toHaveLength(1);
      expect(source.brains.has(880)).toBe(false);
      expect(await source.checkpoint(880)).toBe(undefined);
      const { checkpoints } = await source.exportRun();
      expect(checkpoints).toHaveLength(200);
      expect(checkpoints.filter((c) => c.params)).toHaveLength(24);
    });
    it('asks again for a brain that did not arrive', async () => {
      let broken = true;
      vi.stubGlobal('fetch', async () => new Response('{"params":"x"}', { status: broken ? 503 : 200 }));
      const source = open();
      await expect(source.checkpoint(0)).rejects.toThrow('did not arrive');
      broken = false;
      expect(await source.checkpoint(0)).toMatchObject({ generation: 0, params: 'x' });
    });
  });
});

describe('stored brains', () => {
  it('survive being written as text', () => {
    const a = Float32Array.from({ length: 5000 }, (_, i) => Math.fround(1 / (i - 2499.5)));
    expect(decodeFloats(encodeFloats(a))).toEqual(a);
  });
  it('are written the same way in the browser and in Node', () => {
    const a = Float32Array.from([0, -0, 1e-40, 3.5]);
    expect(encodeFloats(a)).toBe(Buffer.from(a.buffer).toString('base64'));
  });
  it('are gone after starting over', async () => {
    const store = new MemoryStore();
    const learner = new Learner(ALGORITHMS.es, 1);
    const { rows } = await learner.advance(fakeRun(() => 0));
    await store.save('a', learner.snapshot, rows, null);
    expect((await store.load()).rows).toHaveLength(1);
    await store.clear();
    expect(await store.load()).toEqual({ snapshot: null, rows: [] });
  });
});

describe('words', () => {
  it('has English and Chinese for every strategy and every way to fail', () => {
    for (const id of ALGORITHM_IDS) expect(ZH.ways[id].name).toMatch(/[\u4e00-\u9fff]/);
    expect(Object.keys(ZH.why)).toEqual(Object.keys(EN.why));
    const rules = ['judge', 'backsJudge', 'raceJudge'].map((f) => readFileSync(`src/sim/${f}.ts`, 'utf8')).join();
    const reasons = Array.from(rules.matchAll(/this\.failed = '([\w-]+)'/g), (m) => m[1]);
    // The duels name their reasons in types.
    const duel = readFileSync('src/sim/duelJudge.ts', 'utf8') + readFileSync('src/sim/rollJudge.ts', 'utf8') + readFileSync('src/sim/tossJudge.ts', 'utf8');
    for (const [line] of duel.matchAll(/type (?:Roll|Toss)?(?:Loss|Broken|HopFail|Fail) = .*/g)) reasons.push(...Array.from(line.matchAll(/'([\w-]+)'/g), (m) => m[1]));
    expect(new Set(Object.keys(EN.why))).toEqual(new Set(reasons));
    // Everything that gives points has a name. `steady` gives none: it says when points are safe.
    for (const e of EVENT_IDS) for (const p of Object.keys(TASKS[e][3].weights)) if (p !== 'steady') expect(Object.keys(EN.partNames)).toContain(p);
    expect(Object.keys(ZH.partNames).sort()).toEqual(Object.keys(EN.partNames).sort());
  });
});
