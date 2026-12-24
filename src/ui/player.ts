// Plays one stored brain after another. Every attempt is simulated just now, from a start not shown before.
// The checkpoint and the movement always travel together, so a page cannot show one with the numbers of another.
import type { AttemptResult } from '../sim/chairAttempt.ts';
import type { ModelInfo } from '../sim/modelInfo.ts';
import { Crowd, Figure } from '../stage/figure.ts';
import type { MainStage } from '../stage/mainStage.ts';
import { CLASS, hasClass } from '../train/classroom.ts';
import type { ExportedCheckpoint, ExportedRun } from '../train/exported.ts';
import type { FromReplay, ToReplay } from '../workers/replay.worker.ts';
import type { Words } from './words.ts';

export const bestFive = (scores: readonly number[]): number[] =>
  scores.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([, i]) => i);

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
  /** The brain the numbers on the page belong to. With several on screen: the last one, on the right. */
  showing: (Brain & { result: AttemptResult }) | null = null;
  /** Everybody on screen, oldest brain first. */
  lineup: { checkpoint: ExportedCheckpoint; result: AttemptResult }[] = [];
  /** Show 36 practice tries of the chosen brain instead of one test. Counts from the next attempt. */
  wholeClass = false;
  speed = 1;
  /** Seconds into the attempt on screen. */
  time = 0;
  /** Called when a new attempt starts: the moment to change the numbers. */
  onShow = (): void => {};
  onReady = (): void => {};
  onError = (_message: string): void => {};
  private readonly stage: MainStage;
  private readonly choose: () => Promise<Brain[] | null>;
  private readonly worker = new Worker(new URL('../workers/replay.worker.ts', import.meta.url), { type: 'module' });
  private readonly retests = new Map<number, (m: Extract<FromReplay, { type: 'retested' }>) => void>();
  private figure: Figure | null = null;
  private row: Crowd | null = null;
  private crowd: Crowd | null = null;
  /** The five best of the class, once they are known. */
  private marked: number[] = [];
  private info: ModelInfo | null = null;
  private sitting: Float32Array | null = null;
  private pending: { ask: number; brains: Brain[] | null; wholeClass: boolean } | null = null;
  private asked = 0;
  private seed = 0;
  private last = 0;

  /** `choose` says which brain comes next, or several of one AI (oldest first), or null for none. */
  constructor(stage: MainStage, choose: () => Promise<Brain[] | null>) {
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
      this.info = m.info;
      this.figure = new Figure(m.info, await this.stage.bones);
      this.sitting = m.sitting;
      this.figure.pose(m.sitting, m.sitting, 0);
      if (this.showing) this.figure.number = String(this.showing.checkpoint.generation);
      this.stage.scene.add(this.figure.root);
      this.onReady();
    } else if (m.type === 'attempts') {
      const { pending } = this;
      if (m.ask !== pending?.ask || !pending.brains) return; // something else was chosen meanwhile
      if (pending.wholeClass) await this.makeClass();
      else if (pending.brains.length > 1 && this.row?.members.length !== pending.brains.length) await this.makeRow(pending.brains.length);
      if (this.pending !== pending) return;
      const newest = pending.brains.at(-1) as Brain;
      this.lineup = m.results.map((result, i) => ({ checkpoint: (pending.brains?.[i] ?? newest).checkpoint, result }));
      this.showing = { ...newest, result: m.results.at(-1) as AttemptResult };
      this.pending = null;
      this.time = 0;
      this.marked = [];
      this.crowd?.mark([]);
      const wearers = pending.wholeClass ? [this.crowd] : this.lineup.length > 1 ? (this.row?.members ?? []) : [this.figure];
      wearers.forEach((w, i) => w && (w.number = String(this.lineup[i]?.checkpoint.generation)));
      this.show(this.lineup.length);
      this.onShow();
    } else if (m.type === 'retested') {
      this.retests.get(m.ask)?.(m);
      this.retests.delete(m.ask);
    } else this.onError(m.message);
  }

  private async makeRow(count: number): Promise<void> {
    const bones = await this.stage.crowdBones();
    if (!this.info) return;
    if (this.row) this.stage.scene.remove(this.row.root);
    this.row = new Crowd(this.info, bones, count, 'own');
    this.row.members.forEach((m, i) => m.root.position.copy(this.stage.placeInRow(i, count)));
    this.stage.scene.add(this.row.root);
  }
  private async makeClass(): Promise<void> {
    const bones = await this.stage.crowdBones();
    if (!this.info || this.crowd) return;
    this.crowd = new Crowd(this.info, bones, CLASS, 'same');
    this.crowd.members.forEach((m, i) => m.root.position.copy(this.stage.placeInClass(i)));
    this.stage.scene.add(this.crowd.root);
  }
  /** One big figure, a row of them, or the whole class. */
  private show(count: number): void {
    if (this.figure) this.figure.root.visible = count < 2;
    if (this.row) this.row.root.visible = count > 1 && count < CLASS;
    if (this.crowd) this.crowd.root.visible = count === CLASS;
    this.stage.people = Math.max(1, count);
    if (count < 2) this.stage.write([]);
  }

  /** Switch to the chosen brain now instead of after this attempt. */
  async next(): Promise<void> {
    const ask = ++this.asked;
    this.pending = { ask, brains: null, wholeClass: false };
    try {
      const brains = await this.choose();
      if (this.pending?.ask !== ask) return;
      if (!brains?.length) {
        this.pending = null;
        return;
      }
      this.pending.brains = brains;
      const { config, checkpoint } = brains.at(-1) as Brain;
      this.pending.wholeClass = this.wholeClass && hasClass(config, checkpoint);
      if (this.pending.wholeClass) this.send({ type: 'class', ask, config, checkpoint });
      else this.send({ type: 'show', ask, config, checkpoints: brains.map((b) => b.checkpoint), seed: ++this.seed });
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
    this.lineup = [];
    this.pending = null;
    this.show(1);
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
      this.send({ type: 'retest', ask, config, checkpoint });
    });
  }

  /** Call for every picture. */
  draw(now: number): void {
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (this.showing && this.figure) {
      this.time += dt * this.speed;
      const group = this.lineup.length === CLASS ? this.crowd : this.lineup.length > 1 ? this.row : null;
      this.lineup.forEach(({ result: { frames } }, k) => {
        const f = Math.min(frames.length - 1, this.time * 30);
        const i = Math.floor(f);
        const a = frames[i] as Float32Array;
        (group ? group.members[k] : this.figure)?.pose(a, frames[i + 1] ?? a, f - i);
      });
      group?.update();
      // The last pose stays until the next attempt is ready.
      const longest = Math.max(...this.lineup.map((p) => p.result.duration));
      // The class is over: now the best five are known.
      if (group && group === this.crowd && this.time > longest && !this.marked.length) {
        this.marked = bestFive(this.lineup.map((p) => p.result.score));
        group.mark(this.marked);
      }
      if (this.time > longest + (group === this.crowd && group ? 4 : 1.5) * this.speed && !this.pending) void this.next();
    }
    this.stage.render();
  }

  sentence(w: Words): string {
    if (!this.showing) return '';
    if (this.lineup.length === CLASS) {
      const best = Math.max(...this.lineup.map((p) => p.result.seconds));
      return this.marked.length ? w.classOver(best) : w.classNow(this.lineup.filter((p) => this.time < p.result.duration).length, CLASS);
    }
    const { duration, success, seconds, failed, pushes } = this.showing.result;
    // The word stays for a second; the push itself lasts a tenth of one.
    const push = pushes.find((p) => this.time >= p.at && this.time < p.at + 1);
    if (this.time < duration) return `${w.attemptNow(this.time)}${push ? `. ${w.pushed(push.force > 0)}` : ''}`;
    return success ? w.attemptWon(seconds) : w.attemptLost(failed ? (w.why[failed] ?? failed) : null, seconds);
  }
}
