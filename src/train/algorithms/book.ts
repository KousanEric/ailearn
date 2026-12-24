// The notebook that SAC, TD3 and MBPO share: every moment, in the order it was lived.
import type { Rng } from '../../sim/det.ts';
import { OBS_SIZE } from '../../sim/policy.ts';
import { MOVES, type Trace } from '../explore.ts';
import { SCALE } from './common.ts';

/** Moments in the notebook: the latest 100 minutes. */
export const PAGES = 300_000;
/** Moments of pure trying before any learning. */
export const RANDOM_START = 5_000;
/** Practice per round: short, so studying and practising take turns quickly. */
export const MOMENTS = 250;
/** What a coach looks at: the situation and the movement. */
export const COACH = [OBS_SIZE + MOVES, 64, 64, 1] as const;

/** 0: an ordinary moment. 1: the attempt failed here. 2: not a moment, only shows where the last one ended. */
export interface Notebook {
  obs: Float32Array;
  actions: Float32Array;
  rewards: Float32Array;
  marks: Uint8Array;
  next: number;
  used: number;
}
export function writeDown(book: Notebook, t: Trace): void {
  const T = t.rewards.length;
  const size = book.marks.length;
  for (let k = 0; k <= T; k++) {
    const at = book.next;
    for (let i = 0; i < OBS_SIZE; i++) book.obs[at * OBS_SIZE + i] = t.obs[k * OBS_SIZE + i]!;
    if (k < T) for (let i = 0; i < MOVES; i++) book.actions[at * MOVES + i] = Math.max(-1, Math.min(1, t.actions[k * MOVES + i]!));
    book.rewards[at] = k < T ? t.rewards[k]! * SCALE : 0;
    book.marks[at] = k === T ? 2 : k === T - 1 && t.failed ? 1 : 0;
    book.next = (at + 1) % size;
    book.used = Math.min(size, book.used + 1);
  }
}
export const newNotebook = (pages: number): Notebook => ({
  obs: new Float32Array(pages * OBS_SIZE),
  actions: new Float32Array(pages * MOVES),
  rewards: new Float32Array(pages),
  marks: new Uint8Array(pages),
  next: 0,
  used: 0,
});

/** Any page that shows a moment. */
export function anyPage(book: Notebook, rng: Rng): number {
  let i: number;
  do i = Math.floor(rng.uniform() * book.used);
  while (book.marks[i] === 2);
  return i;
}

const FOLLOW = 0.005;
/** The calm copies follow slowly. They keep the coaches from chasing their own guesses. */
export function follow(calm: Float64Array, live: Float64Array): void {
  for (let i = 0; i < calm.length; i++) calm[i]! += FOLLOW * (live[i]! - calm[i]!);
}
