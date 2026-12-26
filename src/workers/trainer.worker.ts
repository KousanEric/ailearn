// Trains one AI in the background of the page. It has its own clock: it does not wait for the screen,
// so a hidden tab keeps learning. The learning itself is in src/train/learner.ts, shared with the Node trainer.
import type { EventId } from '../sim/events.ts';
import { TASKS, worldHash } from '../train/config.ts';
import { Paused, dispatch } from '../train/dispatch.ts';
import { type ExportedCheckpoint, encodeFloats, storeExplore } from '../train/exported.ts';
import { Learner, type Row } from '../train/learner.ts';
import type { Job, JobResult } from '../train/rollouts.ts';
import { type Store, openStore } from '../train/store.ts';
import { ALGORITHMS, type AlgorithmId } from '../train/algorithms/index.ts';
import type { FromRollout } from './rollout.worker.ts';

export type ToTrainer =
  | { type: 'open'; event: EventId; strategy: AlgorithmId; seed: number }
  | { type: 'start'; workers: number }
  | { type: 'pause' }
  | { type: 'restart' }
  | { type: 'checkpoint'; ask: number; generation: number }
  | { type: 'checkpoints'; ask: number };
export type TrainerState = 'loading' | 'ready' | 'training' | 'pausing' | 'finished' | 'busy' | 'failed';
export type FromTrainer =
  | { type: 'opened'; rows: Row[]; permanent: boolean }
  | { type: 'rows'; rows: Row[] }
  | { type: 'state'; state: TrainerState; message?: string }
  | { type: 'answer'; ask: number; checkpoints: ExportedCheckpoint[] };

const post = (m: FromTrainer): void => self.postMessage(m);

type Work = (job: Omit<Job, 'id'>) => Promise<JobResult>;
class Pool {
  private members: { worker: Worker; work: Work }[] = [];

  /** Only between generations: no work may be in flight. */
  resize(count: number): Work[] {
    while (this.members.length > count) this.members.pop()?.worker.terminate();
    while (this.members.length < count) this.members.push(this.hire());
    return this.members.map((m) => m.work);
  }
  private hire(): { worker: Worker; work: Work } {
    const worker = new Worker(new URL('./rollout.worker.ts', import.meta.url), { type: 'module' });
    const work: Work = (job) =>
      new Promise((done, fail) => {
        worker.onmessage = (e: MessageEvent<FromRollout>) => ('result' in e.data ? done(e.data.result) : fail(new Error(e.data.error)));
        worker.onerror = (e) => fail(new Error(e.message || 'a training worker did not start'));
        worker.postMessage({ ...job, id: 0 });
      });
    return { worker, work };
  }
}

const pool = new Pool();
let run: { id: string; store: Store; learner: Learner } | null = null;
let wanted = false; // should training be going on?
let workers = 2;
let loop: Promise<void> | null = null;

async function open(event: EventId, strategy: AlgorithmId, seed: number): Promise<void> {
  const id = `${event}1-${strategy}-s${seed}-${worldHash(event, 1)}`;
  // Two tabs must not train the same AI: they would overwrite each other. The lock ends with this worker.
  try {
    await new Promise<void>((done, fail) => {
      navigator.locks.request(id, { signal: AbortSignal.timeout(2000) }, () => (done(), new Promise(() => {}))).catch(fail);
    });
  } catch {
    return post({ type: 'state', state: 'busy' });
  }
  const store = await openStore();
  const { snapshot, rows } = await store.load(id);
  const learner = new Learner(ALGORITHMS[strategy], seed, Infinity, snapshot ?? undefined, TASKS[event][1]);
  learner.finished = rows.some((r) => r.type === 'end');
  run = { id, store, learner };
  post({ type: 'opened', rows, permanent: store.permanent });
  post({ type: 'state', state: learner.finished ? 'finished' : 'ready' });
}

/** The tested brain together with the test results of exactly that brain. */
function pack(learner: Learner, rows: readonly Row[]): ExportedCheckpoint | null {
  const t = rows.find((r) => r.type === 'test');
  if (!t) return null;
  const { mind } = learner.snapshot;
  const { params, norm } = mind;
  const vary = learner.algorithm.vary?.(mind);
  const { generation, passed, of, median, best, seconds, attempts, simHours } = t;
  return { generation, passed, of, median, best, seconds, attempts, simHours, params: encodeFloats(params), mean: encodeFloats(norm.mean), scale: encodeFloats(norm.scale), ...(vary && { vary: storeExplore(vary) }), ...(learner.help > 0 && { help: learner.help }), ...(learner.easier > 0 && { easier: learner.easier }) };
}

async function train(): Promise<void> {
  if (!run) return;
  const { id, store, learner } = run;
  post({ type: 'state', state: 'training' });
  let unsaved: Row[] = [];
  let saved = performance.now();
  const save = async (): Promise<void> => {
    if (!unsaved.length) return;
    await store.save(id, learner.snapshot, unsaved, pack(learner, unsaved));
    post({ type: 'rows', rows: unsaved }); // the page only hears about work that is safely stored
    unsaved = [];
    saved = performance.now();
  };
  while (wanted && !learner.finished) {
    try {
      const hands = pool.resize(workers);
      const { rows } = await learner.advance((jobs) => dispatch(jobs, hands, () => !wanted));
      unsaved = [...unsaved.filter((r) => r.type !== 'generation' || rows[0]?.type !== 'generation'), ...rows]; // the newest round says it all
      // A notebook is 55 MB: writing it down after every round would take longer than learning.
      if (rows[0]?.type === 'test' || !wanted || performance.now() - saved > ('notebook' in learner.snapshot.mind ? 20000 : 1000)) await save();
    } catch (e) {
      if (e instanceof Paused) continue; // that generation will be done again
      wanted = false;
      pool.resize(0); // the other workers may still be busy: a late answer must never count for a new job
      return post({ type: 'state', state: 'failed', message: String(e) });
    }
  }
  await save();
  post({ type: 'state', state: learner.finished ? 'finished' : 'ready' });
}
function start(): void {
  if (!run || run.learner.finished) return;
  wanted = true;
  loop ??= train().finally(() => {
    loop = null;
    if (wanted && !run?.learner.finished) start(); // started again just as it was stopping
  });
}
async function stop(): Promise<void> {
  wanted = false;
  if (loop) post({ type: 'state', state: 'pausing' });
  await loop;
}

self.onmessage = async (e: MessageEvent<ToTrainer>): Promise<void> => {
  const m = e.data;
  try {
    if (m.type === 'open') await open(m.event, m.strategy, m.seed);
    else if (m.type === 'start') {
      workers = m.workers;
      start();
    } else if (m.type === 'pause') await stop();
    else if (run && m.type === 'restart') {
      await stop();
      await run.store.clear(run.id);
      const { algorithm, seed, task } = run.learner;
      run.learner = new Learner(algorithm, seed, Infinity, undefined, task);
      post({ type: 'opened', rows: [], permanent: run.store.permanent });
      post({ type: 'state', state: 'ready' });
    } else if (run && m.type === 'checkpoint') {
      const c = await run.store.checkpoint(run.id, m.generation);
      post({ type: 'answer', ask: m.ask, checkpoints: c ? [c] : [] });
    } else if (run && m.type === 'checkpoints') post({ type: 'answer', ask: m.ask, checkpoints: await run.store.checkpoints(run.id) });
  } catch (err) {
    post({ type: 'state', state: 'failed', message: String(err) });
  }
};
