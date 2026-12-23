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
  config: TrainConfig & { runSeed: number; world: string };
  checkpoints: ExportedCheckpoint[];
  exams: { generation: number; passed: number; of: number }[];
}

export function decodeFloats(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return new Float32Array(bytes.buffer);
}

/** Progress of a run that may still be training. */
export interface LiveRun {
  name: string;
  generation: number;
  attempts: number;
  simHours: number;
  secondsSinceUpdate: number;
  finished: boolean;
  learnedAt: number | null;
  tests: { generation: number; passed: number; of: number; median: number; best: number }[];
  exams: { generation: number; passed: number; of: number }[];
}
