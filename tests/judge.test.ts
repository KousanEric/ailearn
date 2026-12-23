import { describe, expect, it } from 'vitest';
import { TIMESTEP } from '../src/sim/chairModel.ts';
import { Judge, LEVELS, type Level, type Measurement } from '../src/sim/judge.ts';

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
