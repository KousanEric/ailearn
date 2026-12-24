// Plays one stored brain after another. Every attempt is simulated just now, from a start not shown before.
// The checkpoint and the movement always travel together, so a page cannot show one with the numbers of another.
import type { AttemptResult } from '../sim/chairAttempt.ts';
import { Figure } from '../stage/figure.ts';
import type { MainStage } from '../stage/mainStage.ts';
import type { ExportedCheckpoint, ExportedRun } from '../train/exported.ts';
import type { FromReplay, ToReplay } from '../workers/replay.worker.ts';
import type { Words } from './words.ts';

export interface Brain {
  run: string;
  config: ExportedRun['config'];
  checkpoint: ExportedCheckpoint;
}
export interface Retest {
  generation: number;
  passed: number;
  same: boolean | null;
}

export class Player {
  showing: (Brain & { result: AttemptResult }) | null = null;
  speed = 1;
  /** Seconds into the attempt on screen. */
  time = 0;
  /** Called when a new attempt starts: the moment to change the numbers. */
  onShow = (): void => {};
  onReady = (): void => {};
  onError = (_message: string): void => {};
  private readonly stage: MainStage;
  private readonly choose: () => Promise<Brain | null>;
  private readonly worker = new Worker(new URL('../workers/replay.worker.ts', import.meta.url), { type: 'module' });
  private readonly retests = new Map<number, (m: Extract<FromReplay, { type: 'retested' }>) => void>();
  private figure: Figure | null = null;
  private sitting: Float32Array | null = null;
  private pending: { ask: number; brain: Brain | null } | null = null;
  private asked = 0;
  private seed = 0;
  private last = 0;

  /** `choose` says which brain comes next, or null for none. */
  constructor(stage: MainStage, choose: () => Promise<Brain | null>) {
    this.stage = stage;
    this.choose = choose;
    this.worker.onerror = (e) => this.onError(e.message || 'the physics engine did not start');
    this.worker.onmessage = (e: MessageEvent<FromReplay>) => void this.receive(e.data).catch((x: unknown) => this.onError(String(x)));
  }

  /** Has the physics engine started, so there is a figure to look at? */
  get ready(): boolean {
    return this.figure !== null;
  }

  /** Is an attempt being simulated right now? */
  get waiting(): boolean {
    return this.pending !== null;
  }

  private async receive(m: FromReplay): Promise<void> {
    if (m.type === 'ready') {
      this.figure = new Figure(m.info, await this.stage.bones);
      this.sitting = m.sitting;
      this.figure.pose(m.sitting, m.sitting, 0);
      if (this.showing) this.figure.number = String(this.showing.checkpoint.generation);
      this.stage.scene.add(this.figure.root);
      this.onReady();
    } else if (m.type === 'attempt') {
      if (m.ask !== this.pending?.ask || !this.pending.brain) return; // something else was chosen meanwhile
      this.showing = { ...this.pending.brain, result: m.result };
      this.pending = null;
      this.time = 0;
      if (this.figure) this.figure.number = String(this.showing.checkpoint.generation);
      this.onShow();
    } else if (m.type === 'retested') {
      this.retests.get(m.ask)?.(m);
      this.retests.delete(m.ask);
    } else this.onError(m.message);
  }

  /** Switch to the chosen brain now instead of after this attempt. */
  async next(): Promise<void> {
    const ask = ++this.asked;
    this.pending = { ask, brain: null };
    try {
      const brain = await this.choose();
      if (this.pending?.ask !== ask) return;
      if (!brain) {
        this.pending = null;
        return;
      }
      this.pending.brain = brain;
      this.send({ type: 'show', ask, config: brain.config, checkpoint: brain.checkpoint, seed: ++this.seed });
    } catch (e) {
      if (this.pending?.ask === ask) this.pending = null;
      this.onError(String(e));
    }
  }
  private send(m: ToReplay): void {
    this.worker.postMessage(m);
  }

  /** Nobody on screen: the figure just sits there, and no numbers belong to it. */
  clear(): void {
    this.showing = null;
    this.pending = null;
    if (!this.figure || !this.sitting) return;
    this.figure.pose(this.sitting, this.sitting, 0);
    this.figure.number = '';
  }

  /** The 20 tests again, compared with the results stored when this brain was first tested. */
  retest(brain: Brain): Promise<Retest> {
    const ask = ++this.asked;
    const { checkpoint, config } = brain;
    return new Promise((done) => {
      this.retests.set(ask, (m) => {
        const same = checkpoint.seconds ? JSON.stringify(checkpoint.seconds) === JSON.stringify(m.seconds) : null;
        done({ generation: checkpoint.generation, passed: m.passed, same });
      });
      this.send({ type: 'retest', ask, config, checkpoint, seed: 0 });
    });
  }

  /** Call for every picture. */
  draw(now: number): void {
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const s = this.showing;
    if (s && this.figure) {
      this.time += dt * this.speed;
      const { frames, duration } = s.result;
      const f = Math.min(frames.length - 1, this.time * 30);
      const i = Math.floor(f);
      const a = frames[i] as Float32Array;
      this.figure.pose(a, frames[i + 1] ?? a, f - i);
      // The last pose stays until the next attempt is ready.
      if (this.time > duration + 1.5 * this.speed && !this.pending) void this.next();
    }
    this.stage.render();
  }

  sentence(w: Words): string {
    if (!this.showing) return '';
    const { duration, success, seconds, failed } = this.showing.result;
    if (this.time < duration) return w.attemptNow(this.time);
    return success ? w.attemptWon(seconds) : w.attemptLost(failed ? (w.why[failed] ?? failed) : null, seconds);
  }
}
