import { describe, expect, it } from 'vitest';
import { TIMESTEP } from '../src/sim/chairModel.ts';
import { Judge, LEVELS, type Level, type Measurement } from '../src/sim/judge.ts';
import { Pushes } from '../src/sim/pushes.ts';

const good: Measurement = {
  tiltSin: 0.23, // 13.3 degrees
  frontLegHeight: 0.08,
  lowestFoot: 0.1,
  pelvisOnSeat: true,
  otherFloorContacts: 0,
  forearmChairContacts: 0,
  legChairContacts: 0,
  overlap: 0.001,
  topSpeed: 2,
};
const play = (level: Level, seconds: number, at: (t: number) => Partial<Measurement> = () => ({})): Judge => {
  const j = new Judge(level);
  for (let i = 0; i < Math.round(seconds / TIMESTEP); i++) if (!j.step({ ...good, ...at(i * TIMESTEP) })) break;
  return j;
};

describe('level 1', () => {
  it('passes after 10 unbroken seconds, and not a step sooner', () => {
    expect(play(LEVELS[1], 10).success).toBe(true);
    expect(play(LEVELS[1], 10 - TIMESTEP).success).toBe(false);
  });
  it('counts only while the chair is tipped at least 12 degrees', () => {
    const sin = (deg: number): number => Math.sin((deg * Math.PI) / 180);
    expect(play(LEVELS[1], 10, () => ({ tiltSin: sin(12.01) })).success).toBe(true);
    expect(play(LEVELS[1], 14, () => ({ tiltSin: sin(11.9) })).seconds).toBe(0);
  });
  it('does not mind feet on the floor', () => {
    expect(play(LEVELS[1], 10, () => ({ lowestFoot: 0 })).success).toBe(true);
  });
  it('starts again when the legs touch down once', () => {
    const j = play(LEVELS[1], 14, (t) => (Math.abs(t - 6) < TIMESTEP / 2 ? { frontLegHeight: 0.029 } : {}));
    expect(j.success).toBe(false);
    expect(j.seconds).toBeCloseTo(8, 1);
  });
  it('gives nothing for shaking the chair quickly', () => {
    const j = play(LEVELS[1], 14, (t) => ({ frontLegHeight: Math.floor(t * 25) % 2 ? 0.06 : 0 }));
    expect(j.seconds).toBeLessThan(0.05);
  });
});

describe('level 2', () => {
  it('needs both feet up as well', () => {
    expect(play(LEVELS[2], 5).success).toBe(true);
    expect(play(LEVELS[2], 9, () => ({ lowestFoot: 0.019 })).seconds).toBe(0);
  });
});

describe('level 3', () => {
  it('is level 2 for 10 seconds', () => {
    expect(play(LEVELS[3], 10).success).toBe(true);
    expect(play(LEVELS[3], 10 - TIMESTEP).success).toBe(false);
    expect(play(LEVELS[3], 14, () => ({ lowestFoot: 0.019 })).seconds).toBe(0);
  });
  it('gives two gentle pushes during every hold that lasts 10 seconds', () => {
    let forwards = 0;
    for (let seed = 0; seed < 50; seed++) {
      const p = new Pushes(seed);
      const pushed: number[] = [];
      for (let i = 0; i < 10 / TIMESTEP; i++) if (p.next(i, i * TIMESTEP)) pushed.push(i * TIMESTEP);
      expect(pushed).toHaveLength(50); // 2 x 0.1 s
      const [first, second] = p.given as [{ at: number; force: number }, { at: number; force: number }];
      expect(first.at > 1.99 && first.at < 4.01 && second.at > 5.99 && second.at < 8.01).toBe(true);
      for (const { force } of p.given) {
        expect(Math.abs(force) >= 15 && Math.abs(force) <= 30).toBe(true);
        if (force > 0) forwards++;
      }
      expect(new Pushes(seed).planned).toEqual(p.planned);
    }
    expect(forwards).toBeGreaterThan(30);
    expect(forwards).toBeLessThan(70);
  });
  it('gives both pushes again after a hold was broken', () => {
    const p = new Pushes(1);
    for (let i = 0; i < 5 / TIMESTEP; i++) p.next(i, i * TIMESTEP);
    expect(p.given).toHaveLength(1);
    for (let i = 0; i < 10 / TIMESTEP; i++) p.next(i, 5 + i * TIMESTEP);
    expect(p.given).toHaveLength(3);
    expect(p.given[1]?.force).toBe(p.given[0]?.force);
  });
});

describe('ways to fail', () => {
  const cases: [string, Partial<Measurement>, string][] = [
    ['tilting past 40 degrees', { tiltSin: Math.sin((40.1 * Math.PI) / 180) }, 'tipped-over'],
    ['a hand or knee on the floor', { otherFloorContacts: 1 }, 'body-on-floor'],
    ['holding the chair', { forearmChairContacts: 1 }, 'hand-on-chair'],
    ['hooking a foot around the chair', { legChairContacts: 1 }, 'foot-hooked-chair'],
    ['a foot sinking into the floor', { overlap: 0.011 }, 'passed-through'],
    ['broken numbers', { topSpeed: NaN }, 'numbers-broke'],
    ['a broken tilt', { tiltSin: NaN }, 'tipped-over'],
  ];
  it.each(cases)('%s ends the attempt', (_, bad, reason) => {
    const j = play(LEVELS[1], 12, (t) => (t > 9 ? bad : {}));
    expect(j.failed).toBe(reason);
    expect(j.success).toBe(false);
  });
  it('standing up ends the attempt, a tiny bounce does not', () => {
    expect(play(LEVELS[1], 12, (t) => (t > 5 ? { pelvisOnSeat: false } : {})).failed).toBe('left-seat');
    expect(play(LEVELS[1], 12, (t) => (t > 5 && t < 5.06 ? { pelvisOnSeat: false } : {})).success).toBe(true);
  });
  it('a failure is final', () => {
    const j = new Judge(LEVELS[1]);
    j.step({ ...good, otherFloorContacts: 1 });
    for (let i = 0; i < 3000; i++) j.step(good);
    expect(j.success).toBe(false);
  });
});
