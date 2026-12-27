// How the controlled tests of D-120 and D-123 are read: why do some AIs forget everything right after they go up a level,
// and does the sling hold them back in the race too? Both rules were written before the results were there.

/** One test of 20 tries. */
export interface Tested {
  generation: number;
  passed: number;
  of: number;
  median: number;
  /** How far every single try got. In the race: seconds, steps or metres. */
  seconds?: readonly number[];
}
/** The first test is taken on arrival, before any practice. The eight after it are the two hours that we look at. */
const LOOKED_AT = 8;

/** Tries passed in the eight tests after the first one. null: there are not that many tests. */
export function passedAfterFirst(tests: readonly Tested[]): number | null {
  const later = tests.slice(1, 1 + LOOKED_AT);
  return later.length < LOOKED_AT ? null : later.reduce((n, t) => n + t.passed, 0);
}

/** Did our repetition come out exactly like the training that it repeats? Same brains at the same time, same results in the first `n` tests. */
export function comparable(ours: readonly Tested[], cloud: readonly Tested[], n = 1 + LOOKED_AT): boolean {
  if (ours.length < n || cloud.length < n) return false;
  return cloud.slice(0, n).every((t, i) => {
    const o = ours[i]!;
    return o.generation === t.generation && o.passed === t.passed && o.of === t.of && o.median === t.median;
  });
}

/**
 * Is it the cause? Only one thing may differ from our program (the way "sling-empty"): `without` is the way in which the
 * suspect is missing. It is a cause if every single AI passes more tries without it. If it made no difference at all, all five
 * would do that in 1 of 32 cases.
 */
export function blame(ais: readonly Readonly<Record<string, number | null>>[], without: string): 'a cause' | 'not shown to be a cause' | 'not finished' {
  const pairs = ais.map((ai) => [ai[without] ?? null, ai['sling-empty'] ?? null] as const);
  if (pairs.length < 5 || pairs.some(([a, b]) => a === null || b === null)) return 'not finished';
  return pairs.every(([a, b]) => a! > b!) ? 'a cause' : 'not shown to be a cause';
}

// The race (D-123). There the next level is something new, and the sling could be useful for that. So here it has to be shown
// for new things too. Everybody goes on from the moment at which they passed level 1, once more, without the sling.

/** The two hours that we look at end here: MBPO thinks so long that it only gets half of the time. */
export const lastHour = (way: string): number => (way === 'mbpo' ? 4 : 8);
/** So many AIs of all have to get further without the sling. If it made no difference, that would happen in 1 of 46 cases. */
export const FURTHER_NEEDED = { of: 25, atLeast: 18 } as const;

/**
 * How far the tries got on average in the last two hours of practice, that is in the last eight tests. There is a test every
 * quarter of an hour. Whoever learned the level before has stopped, and then every test counts as the goal. null: not there yet.
 */
export function howFar(tests: readonly Tested[], hour: number, goal: number, learnedAt: number | null): number | null {
  const last = 4 * hour;
  let sum = 0;
  for (let i = last - LOOKED_AT + 1; i <= last; i++) {
    const seconds = tests[i]?.seconds;
    if (seconds?.length) sum += seconds.reduce((a, b) => a + b, 0) / seconds.length;
    else if (learnedAt !== null) sum += goal;
    else return null;
  }
  return sum / LOOKED_AT;
}

/** One AI of the race, with the sling (that is the training in the cloud) and without it. */
export interface RacePair {
  far: { with: number | null; without: number | null };
}
/** PPO got through all levels. Hours of practice for levels 2 to 5 together. Infinity: one of them was not learned. */
export interface RaceHours {
  with: number;
  without: number;
}
/**
 * Only if both come out we propose to run the final again: at least 18 of all 25 AIs get further in level 2 without the sling,
 * and all five PPO teams need less practice for levels 2 to 5.
 */
export function heldBack(pairs: readonly RacePair[], ppo: readonly RaceHours[]): { further: number; of: number; quicker: number; answer: 'yes' | 'not shown' | 'not finished' } {
  const all = pairs.filter((p) => p.far.with !== null && p.far.without !== null);
  const further = all.filter((p) => p.far.without! > p.far.with!).length;
  const quicker = ppo.filter((h) => h.without < h.with).length;
  // As soon as those who are missing could not change it any more, it is decided.
  const lost = further + (FURTHER_NEEDED.of - all.length) < FURTHER_NEEDED.atLeast;
  const complete = all.length === FURTHER_NEEDED.of && ppo.length === 5;
  return { further, of: all.length, quicker, answer: lost ? 'not shown' : !complete ? 'not finished' : further >= FURTHER_NEEDED.atLeast && quicker === 5 ? 'yes' : 'not shown' };
}
