import type { TrainConfig } from './config.ts';

/** One tested brain, together with the test results of exactly that brain. */
export interface ExportedCheckpoint {
  generation: number;
  passed: number;
  of: number;
  median: number;
  best: number; // best test result so far, up to this generation
  seconds: number[] | null; // every test attempt, in seed order
  attempts: number;
  simHours: number;
  params: string; // base64 Float32Array
  mean: string;
  scale: string;
}
export interface ExportedRun {
  name: string;
  level: 1;
  config: TrainConfig & { runSeed: number; world: string; strategy: string; budget: number };
  checkpoints: ExportedCheckpoint[];
  exams: { generation: number; passed: number; of: number }[];
}

export function decodeFloats(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return new Float32Array(bytes.buffer);
}

/** Progress of one AI that may still be training. */
export interface LiveAi {
  name: string; // "<strategy>-s<number>"
  strategy: string;
  number: number;
  generation: number;
  attempts: number;
  simHours: number;
  budgetHours: number;
  finished: boolean;
  learnedAt: number | null;
  tests: { generation: number; passed: number; of: number; median: number; best: number; simHours: number }[];
  exams: { generation: number; passed: number; of: number }[];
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
