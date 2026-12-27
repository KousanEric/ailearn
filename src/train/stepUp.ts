// How the controlled test of D-120 is read: why do some AIs forget everything right after they go up a level?
// Written before the results were there.

/** One test of 20 tries. */
export interface Tested {
  generation: number;
  passed: number;
  of: number;
  median: number;
}
/** The first test is taken on arrival, before any practice. The eight after it are the two hours that we look at. */
const LOOKED_AT = 8;

/** Tries passed in the eight tests after the first one. null: there are not that many tests. */
export function passedAfterFirst(tests: readonly Tested[]): number | null {
  const later = tests.slice(1, 1 + LOOKED_AT);
  return later.length < LOOKED_AT ? null : later.reduce((n, t) => n + t.passed, 0);
}

/** Did our repetition come out exactly like the training that it repeats? Same brains at the same time, same results. */
export function comparable(ours: readonly Tested[], cloud: readonly Tested[]): boolean {
  const n = 1 + LOOKED_AT;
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
