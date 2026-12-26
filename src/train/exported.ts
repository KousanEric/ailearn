import type { Explore } from './explore.ts';
import type { History } from './history.ts';
import type { RewardWeights } from '../sim/attempt.ts';
import type { EventId } from '../sim/events.ts';
import type { LevelId } from '../sim/judge.ts';
import type { AlgorithmId } from './algorithms/index.ts';

/** The result of one test, with the practice up to then. */
export interface TestNumbers {
  generation: number;
  passed: number;
  of: number;
  median: number;
  best: number; // best test result so far, up to this generation
  seconds: number[] | null; // every test attempt, in seed order
  attempts: number;
  simHours: number;
}
/** One tested brain, together with the test results of exactly that brain. */
export interface ExportedCheckpoint extends TestNumbers {
  params: string; // base64 Float32Array
  mean: string;
  scale: string;
  /** How this AI varied its movements when it practised. Missing for those that vary the whole brain. */
  vary?: StoredExplore;
  /** Share of the weight that a sling carried when it practised. Missing if there was none. */
  help?: number;
  /** How much of the way to this level was still missing when it practised. Missing if it was exactly like the test. */
  easier?: number;
}
/** Explore as plain text. */
export type StoredExplore = Exclude<Explore, { kind: 'own' }> | { kind: 'own'; head: string };
export interface ExportedRun {
  name: string;
  /** budget: physics steps this AI may practise, or null for no limit. */
  config: { event: EventId; level: LevelId; weights: RewardWeights; testEvery: number; runSeed: number; world: string; strategy: AlgorithmId; budget: number | null };
  /** In a published run some tests have only their numbers. */
  checkpoints: (TestNumbers & Partial<ExportedCheckpoint>)[];
  exams: { generation: number; passed: number; of: number }[];
}
/**
 * A finished run on the website: the numbers of every test, but only some of the brains (see `keptBrains`), each in a
 * file of its own. With all of them, the results of the six events would be larger than a website on GitHub may be.
 */
export interface PublishedRun extends Omit<ExportedRun, 'checkpoints'> {
  tests: TestNumbers[];
  brains: number[];
}

/** One line of public/runs/index.json. */
export interface ExportedRunInfo {
  name: string;
  event: EventId;
  strategy: AlgorithmId;
  seed: number;
  level: LevelId;
}

export function decodeFloats(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return new Float32Array(bytes.buffer);
}
export function encodeFloats(a: Float32Array): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export const storeExplore = (e: Explore): StoredExplore => (e.kind === 'own' ? { ...e, head: encodeFloats(e.head) } : e);
export const readExplore = (e: StoredExplore): Explore => (e.kind === 'own' ? { ...e, head: decodeFloats(e.head) } : e);

/** How far up an AI has got in an event where every exam it passes takes it to the next level. */
export interface Climb {
  /** Its hours of practice in total when it passed level 1, level 2 and so on. */
  passed: number[];
  /** Its hours of practice in total until now. */
  hours: number;
  /** The level it practises now, or practised last. */
  level: LevelId;
}
/** Progress of one AI that may still be training. If it climbs, tests and exams are the ones of its present level. */
export interface LiveAi extends History {
  name: string; // "<strategy>-s<number>", and "-level<n>" above level 1
  climb?: Climb;
  strategy: AlgorithmId;
  number: number;
  budgetHours: number;
}
export interface LiveStatus {
  /** Seconds since any trainer wrote anything. */
  secondsSinceUpdate: number;
  ais: LiveAi[];
}

/** Movements from the latest test of one AI, exactly as the trainer simulated them. */
export interface RecordedView {
  generation: number;
  passed: number;
  of: number;
  attempts: { seed: number; success: boolean; seconds: number; failed: string | null; duration: number; frames: string }[];
}
