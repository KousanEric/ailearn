// What all events have in common: some people, each with a brain, try something once.
import type { MainModule, MjModel } from '@mujoco/mujoco';
import type { LevelId } from './judge.ts';
import type { BrainShape } from './policy.ts';

/** Weight of every part of the score, per second of simulated time. Every event has its own parts. */
export type RewardWeights = Readonly<Record<string, number>>;
export type RewardParts = Record<string, number>;

export interface AttemptResult {
  seed: number;
  score: number;
  parts: RewardParts;
  /** How much of the goal was reached: seconds held, or steps or metres where the goal is counted in those. */
  seconds: number;
  success: boolean;
  failed: string | null;
  duration: number; // simulated seconds until the end
  physicsSteps: number;
  /** Deepest overlap between a person and anything else, metres. */
  maxOverlap: number;
  /** When somebody pushed (seconds into the attempt) and how hard (newtons, plus is forwards). */
  pushes: { at: number; force: number }[];
  /** Numbers worth knowing that only this event has. */
  facts: Record<string, number>;
  /** Only in a duel: the learner's place (0 = A, 1 = B), how the winner won, and why the other one lost. */
  match?: { place: 0 | 1; how: How | null; other: string | null };
  /** 30 fps states, only when recording. */
  frames: Float32Array[];
}

/**
 * How a match was won.
 * Hopping duel: `knocked`: the two touched less than a second before the loser lost. `dodged`: the loser charged, missed,
 * and lost less than a second later. Log rolling: `stopped`: the winner stopped the log so suddenly that the other one fell.
 * `alone`: the loser simply lost.
 */
export type How = 'knocked' | 'dodged' | 'stopped' | 'alone';
/**
 * A match that nobody has lost after a minute is a draw. The spec had 20 seconds for hopping and 30 for the log, but two
 * equally good fighters usually need longer than that, and most of their matches were draws (D-110, D-111).
 */
export const MATCH_TIME = 60; // s
/** Plays a match to its end at once, and keeps all its pictures. */
export function toTheEnd<M extends { frames: Float32Array[] }>(match: Generator<Float32Array, M, void>): M {
  const frames: Float32Array[] = [];
  for (;;) {
    const next = match.next();
    if (next.done) return { ...next.value, frames };
    frames.push(next.value);
  }
}
/** The place of the one who learns: 0 = A, 1 = B. Of every two neighbouring seeds one gives each. */
export const placeFor = (seed: number): 0 | 1 => (seed & 1) as 0 | 1;

/** Anything that looks at the situation and answers with a few numbers between -1 and 1. */
export interface Actor {
  act(obs: Float64Array): Float64Array;
}

/** Hears about every moment of an attempt. Used by the algorithms that learn from single movements. */
export interface Witness {
  /** Score earned by the latest movement. */
  reward(value: number): void;
  /** The situation at the end. `failed` is false if only the time was up. */
  end(obs: Float64Array, failed: boolean): void;
}

export interface AttemptOptions {
  level: LevelId;
  weights: RewardWeights;
  /** Share of everybody's weight that a sling carries, in events that have one. Only for practice. */
  help?: number;
  /** From 1 (like the level below) to 0 (this level), where something gets harder step by step. Only for practice. */
  easier?: number;
  /** Allow different movements left and right. */
  free?: boolean;
  record?: boolean;
  /** Adds up observations for normalisation: [sum..., sum of squares..., count]. */
  obsStats?: Float64Array;
  /** In a duel: the one who is not learning, and after how many seconds the match is a draw. */
  opponent?: Actor;
  matchTime?: number;
  /** One for every person. */
  witnesses?: readonly Witness[];
  /** End as soon as the goal is reached (tests), or play to the time limit (training). */
  stopOnSuccess?: boolean;
}

/** One event in its own physics world. */
export interface EventSim {
  /** Everybody has a brain of their own, or the same one. */
  readonly people: number;
  readonly brain: BrainShape;
  readonly sim: { readonly model: MjModel; reset(seed: number): void; qposCopy(): Float32Array };
  /** One actor for every person. */
  run(actors: readonly Actor[], seed: number, opt: AttemptOptions): AttemptResult;
}
export type OpenEvent = (mj: MainModule) => EventSim;

/** Adds one observation to the sums. */
export function noteSeen(stats: Float64Array, obs: Float64Array): void {
  const n = obs.length;
  for (let k = 0; k < n; k++) {
    const x = obs[k] as number;
    stats[k] = (stats[k] as number) + x;
    stats[n + k] = (stats[n + k] as number) + x * x;
  }
  stats[2 * n] = (stats[2 * n] as number) + 1;
}
