// Where the page gets a training run from. The page does not know or care which one it is,
// except for the label: training in this browser, or trained before.
import type { EventId } from '../sim/events.ts';
import type { FromTrainer, ToTrainer, TrainerState } from '../workers/trainer.worker.ts';
import { TEST_EVERY } from './learner.ts';
import { TASKS, worldHash } from './config.ts';
import type { ExportedCheckpoint, ExportedRun, ExportedRunInfo, PublishedRun, TestNumbers } from './exported.ts';
import { type History, addRow, emptyHistory } from './history.ts';
import { PASS_EXAM } from './learner.ts';
import type { AlgorithmId } from './algorithms/index.ts';

export interface Source {
  readonly kind: 'browser' | 'recorded';
  readonly config: ExportedRun['config'];
  readonly history: History;
  readonly state: TrainerState;
  readonly message: string;
  /** Will progress still be there after closing the page? */
  readonly permanent: boolean;
  /** Called after every real change. */
  onChange: () => void;
  /** The tests whose brains can still be watched, or null if that goes for all of them. */
  readonly brains: ReadonlySet<number> | null;
  checkpoint(generation: number): Promise<ExportedCheckpoint | undefined>;
  exportRun(): Promise<ExportedRun>;
  start(workers: number): void;
  pause(): void;
  restart(): void;
  close(): void;
}

function configOf(event: EventId, strategy: AlgorithmId, runSeed: number): ExportedRun['config'] {
  return { event, level: 1, weights: TASKS[event][1].weights, testEvery: TEST_EVERY, runSeed, world: worldHash(event, 1), strategy, budget: null };
}

/** Real training, in workers of this very page. */
export class BrowserSource implements Source {
  readonly kind = 'browser';
  readonly config: ExportedRun['config'];
  history = emptyHistory();
  state: TrainerState = 'loading';
  message = '';
  readonly brains = null;
  permanent = true;
  onChange = (): void => {};
  private readonly worker = new Worker(new URL('../workers/trainer.worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, (c: ExportedCheckpoint[]) => void>();
  private asked = 0;

  constructor(event: EventId, strategy: AlgorithmId, seed: number) {
    this.config = configOf(event, strategy, seed);
    this.worker.onerror = (e) => this.failed(e.message || 'training could not start');
    this.worker.onmessage = (e: MessageEvent<FromTrainer>) => {
      const m = e.data;
      if (m.type === 'answer') {
        this.waiting.get(m.ask)?.(m.checkpoints);
        this.waiting.delete(m.ask);
        return;
      }
      if (m.type === 'opened') {
        this.history = emptyHistory();
        this.permanent = m.permanent;
      }
      if (m.type === 'state') {
        this.state = m.state;
        this.message = m.message ?? '';
      } else for (const row of m.rows) addRow(this.history, row);
      this.onChange();
    };
    this.send({ type: 'open', event, strategy, seed });
  }
  private failed(message: string): void {
    this.state = 'failed';
    this.message = message;
    this.onChange();
  }
  private send(m: ToTrainer): void {
    this.worker.postMessage(m);
  }
  private ask(m: { type: 'checkpoint'; generation: number } | { type: 'checkpoints' }): Promise<ExportedCheckpoint[]> {
    const ask = ++this.asked;
    return new Promise((done) => {
      this.waiting.set(ask, done);
      this.send({ ...m, ask });
    });
  }
  async checkpoint(generation: number): Promise<ExportedCheckpoint | undefined> {
    return (await this.ask({ type: 'checkpoint', generation }))[0];
  }
  async exportRun(): Promise<ExportedRun> {
    const { event, strategy, runSeed } = this.config;
    return { name: `${event}-${strategy}-s${runSeed}`, config: this.config, checkpoints: await this.ask({ type: 'checkpoints' }), exams: this.history.exams };
  }
  start(workers: number): void {
    this.send({ type: 'start', workers });
  }
  pause(): void {
    this.send({ type: 'pause' });
  }
  restart(): void {
    this.send({ type: 'restart' });
  }
  close(): void {
    this.worker.terminate(); // also ends its own workers and frees the lock
  }
}

/** A run that was trained before and is only shown here. Always labelled as pre-trained. */
export class RecordedSource implements Source {
  readonly kind = 'recorded';
  readonly history = emptyHistory();
  readonly permanent = true;
  readonly message = '';
  readonly brains: ReadonlySet<number>;
  onChange = (): void => {};
  private readonly run: PublishedRun;

  constructor(run: PublishedRun) {
    if (run.config.world !== worldHash(run.config.event, run.config.level)) throw new Error('This run was trained with different physics or rules.');
    this.run = run;
    this.brains = new Set(run.brains);
    for (const t of run.tests) addRow(this.history, { ...t, type: 'test', seconds: t.seconds ?? [], failed: {}, facts: {} });
    const last = run.tests.at(-1);
    const learned = run.exams.find((e) => e.passed >= PASS_EXAM);
    Object.assign(this.history, {
      generation: last?.generation ?? 0,
      attempts: last?.attempts ?? 0,
      simHours: last?.simHours ?? 0,
      exams: run.exams,
      learnedAt: learned?.generation ?? null,
    });
  }
  static async list(): Promise<ExportedRunInfo[]> {
    try {
      const r = await fetch('./runs/index.json');
      return r.ok ? ((await r.json()) as ExportedRunInfo[]) : [];
    } catch {
      return []; // no pre-trained runs were published with this page
    }
  }
  static async load(name: string): Promise<RecordedSource> {
    const r = await fetch(`./runs/${name}.json`);
    if (!r.ok) throw new Error(`There is no pre-trained run called ${name}.`);
    return new RecordedSource((await r.json()) as PublishedRun);
  }
  get config(): ExportedRun['config'] {
    return this.run.config;
  }
  get state(): TrainerState {
    return 'finished';
  }
  /** Brains that were asked for, so that every one is loaded only once. */
  private readonly loaded = new Map<number, Promise<ExportedCheckpoint>>();
  async checkpoint(generation: number): Promise<ExportedCheckpoint | undefined> {
    const numbers = this.run.tests.find((t) => t.generation === generation);
    if (!numbers || !this.brains.has(generation)) return undefined;
    const known = this.loaded.get(generation);
    if (known) return known;
    const coming = this.fetchBrain(numbers);
    this.loaded.set(generation, coming);
    coming.catch(() => this.loaded.delete(generation)); // next time it is asked for again
    return coming;
  }
  private async fetchBrain(numbers: TestNumbers): Promise<ExportedCheckpoint> {
    const r = await fetch(`./runs/${this.run.name}/${numbers.generation}.json`);
    if (!r.ok) throw new Error(`The brain of generation ${numbers.generation} did not arrive.`);
    return { ...numbers, ...((await r.json()) as Omit<ExportedCheckpoint, keyof TestNumbers>) };
  }
  async exportRun(): Promise<ExportedRun> {
    const { tests, brains, ...run } = this.run;
    const stored = new Map((await Promise.all(brains.map((g) => this.checkpoint(g)))).map((c) => [c?.generation, c]));
    return { ...run, checkpoints: tests.map((t) => stored.get(t.generation) ?? t) };
  }
  start(): void {}
  pause(): void {}
  restart(): void {}
  close(): void {}
}
