// Plays one stored brain after another. Every attempt is simulated just now, from a start not shown before.
// The checkpoint and the movement always travel together, so a page cannot show one with the numbers of another.
import type { AttemptResult } from '../sim/attempt.ts';
import type { ModelInfo } from '../sim/modelInfo.ts';
import { Crowd, type CrowdMember, Figure } from '../stage/figure.ts';
import type { MainStage } from '../stage/mainStage.ts';
import { type EventId, unitOf } from '../sim/events.ts';
import { classSize, hasClass } from '../train/classroom.ts';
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

/** Everything on the stage that belongs to one event. */
interface Cast {
  event: EventId;
  info: ModelInfo;
  /** How they sit before anything has been learned. */
  sitting: Float32Array;
  figure: Figure;
  row: Crowd | null;
  crowd: Crowd | null;
  /** Attempts in the class. */
  size: number;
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
  private event: EventId = 'chair';
  private readonly casts = new Map<EventId, Cast>();
  /** The five best of the class, once they are known. */
  private marked: number[] = [];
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

  private get cast(): Cast | undefined {
    return this.casts.get(this.event);
  }
  /** Has the physics engine started, so there is somebody to look at? */
  get ready(): boolean {
    return this.cast !== undefined;
  }
  /** Go to another event. Nobody is shown until the next attempt. */
  open(event: EventId): void {
    if (event !== this.event) for (const c of this.casts.values()) for (const x of [c.figure, c.row, c.crowd]) if (x) x.root.visible = false;
    this.event = event;
    this.stage.event = event;
    this.clear();
    if (!this.cast) this.send({ type: 'world', event });
  }

  private jobNames: readonly string[] = [];
  /** Toss and catch: small words on the chests, in the language of the page. */
  set jobs(names: readonly string[]) {
    this.jobNames = names;
    const team = this.casts.get('toss');
    if (team) team.figure.jobs = names;
  }

  /** Is a whole class on screen? */
  get isClass(): boolean {
    return this.lineup.length > 5;
  }
  /** Is an attempt being simulated right now? */
  get waiting(): boolean {
    return this.pending !== null;
  }

  private async receive(m: FromReplay): Promise<void> {
    if (m.type === 'world') {
      const bones = await this.stage.bones;
      if (this.casts.has(m.event)) return;
      const figure = new Figure(m.event, m.info, bones);
      this.casts.set(m.event, { event: m.event, info: m.info, sitting: m.sitting, figure, row: null, crowd: null, size: classSize(m.event) });
      figure.pose(m.sitting, m.sitting, 0);
      figure.root.visible = m.event === this.event;
      if (m.event === 'toss') figure.jobs = this.jobNames;
      if (this.showing) figure.number = String(this.showing.checkpoint.generation);
      this.stage.scene.add(figure.root);
      if (m.event === this.event) this.onReady();
    } else if (m.type === 'attempts') {
      // On a slow connection the movements can be ready before the skeleton has arrived. They wait for it.
      await this.stage.bones;
      const { pending } = this;
      const { cast } = this;
      if (m.ask !== pending?.ask || !pending.brains || !cast) return; // something else was chosen meanwhile
      if (pending.wholeClass) await this.makeClass(cast);
      else if (pending.brains.length > 1 && cast.row?.members.length !== pending.brains.length) await this.makeRow(cast, pending.brains.length);
      if (this.pending !== pending) return;
      const newest = pending.brains.at(-1) as Brain;
      this.lineup = m.results.map((result, i) => ({ checkpoint: (pending.brains?.[i] ?? newest).checkpoint, result }));
      this.showing = { ...newest, result: m.results.at(-1) as AttemptResult };
      this.pending = null;
      this.time = 0;
      this.marked = [];
      cast.crowd?.mark([]);
      if (cast.crowd) cast.crowd.sling = newest.checkpoint.help ?? 0;
      const wearers = pending.wholeClass ? [cast.crowd] : this.lineup.length > 1 ? (cast.row?.members ?? []) : [cast.figure];
      wearers.forEach((w, i) => w && (w.number = String(this.lineup[i]?.checkpoint.generation)));
      this.show(this.lineup.length);
      this.onShow();
    } else if (m.type === 'retested') {
      this.retests.get(m.ask)?.(m);
      this.retests.delete(m.ask);
    } else this.onError(m.message);
  }

  private async makeRow(cast: Cast, count: number): Promise<void> {
    const bones = await this.stage.crowdBones();
    if (cast.row) this.stage.scene.remove(cast.row.root);
    cast.row = new Crowd(cast.event, cast.info, bones, count, 'own');
    cast.row.members.forEach((m, i) => m.root.position.copy(this.stage.placeInRow(i, count)));
    this.stage.scene.add(cast.row.root);
  }
  private async makeClass(cast: Cast): Promise<void> {
    const bones = await this.stage.crowdBones();
    if (cast.crowd) return;
    cast.crowd = new Crowd(cast.event, cast.info, bones, cast.size, 'same');
    cast.crowd.members.forEach((m, i) => m.root.position.copy(this.stage.placeInClass(i)));
    this.stage.scene.add(cast.crowd.root);
  }
  /** One big figure, a row of them, or the whole class. */
  private show(count: number): void {
    const { cast } = this;
    if (cast) {
      cast.figure.root.visible = count < 2;
      if (cast.row) cast.row.root.visible = count > 1 && count < cast.size;
      if (cast.crowd) cast.crowd.root.visible = count === cast.size;
    }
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
    if (!this.cast) return;
    const { figure, sitting } = this.cast;
    figure.pose(sitting, sitting, 0);
    figure.number = '';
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
    const { cast } = this;
    if (this.showing && cast) {
      this.time += dt * this.speed;
      const metres: number[] = [];
      const group = this.isClass ? cast.crowd : this.lineup.length > 1 ? cast.row : null;
      this.lineup.forEach(({ result: { frames } }, k) => {
        const f = Math.min(frames.length - 1, this.time * 30);
        const i = Math.floor(f);
        const a = frames[i] as Float32Array;
        const who = group ? (group.members[k] as CrowdMember) : cast.figure;
        who.pose(a, frames[i + 1] ?? a, f - i);
        metres[k] = who.metres;
      });
      if (cast.event === 'race') this.stage.follow(metres, dt);
      else if (cast.event === 'duel' && !group) this.stage.watch(cast.figure.places, dt);
      else if (cast.event === 'backs' && !group) this.stage.rise(cast.figure.hipHeight, dt);
      group?.update();
      // The last pose stays until the next attempt is ready.
      const longest = Math.max(...this.lineup.map((p) => p.result.duration));
      // The class is over: now the best five are known.
      if (group && this.isClass && this.time > longest && !this.marked.length) {
        this.marked = bestFive(this.lineup.map((p) => p.result.score));
        group.mark(this.marked);
      }
      if (this.time > longest + (this.isClass ? 4 : 1.5) * this.speed && !this.pending) void this.next();
    }
    this.stage.render();
  }

  sentence(w: Words): string {
    if (!this.showing) return '';
    const { event, level } = this.showing.config;
    const amount = (n: number): string => w.amount(n, unitOf(event, level));
    if (this.isClass) {
      const best = Math.max(...this.lineup.map((p) => p.result.seconds));
      return this.marked.length ? w.classOver(amount(best)) : w.classNow(this.lineup.filter((p) => this.time < p.result.duration).length, this.lineup.length);
    }
    const { duration, success, seconds, failed, pushes, facts } = this.showing.result;
    // The word stays for a second; the push itself lasts a tenth of one.
    const push = pushes.find((p) => this.time >= p.at && this.time < p.at + 1);
    if (this.time < duration) {
      const far = event === 'race' && unitOf(event, level) === 'metres' && this.cast ? w.amount(Math.max(0, this.cast.figure.metres), 'metres') : '';
      const log = event === 'roll' && this.cast ? w.log(this.cast.figure.logSpeed) : '';
      return [w.attemptNow(this.time), far, log, push ? w.pushed(push.force > 0) : ''].filter(Boolean).join(w.code === 'zh' ? '，' : ', ');
    }
    const share = facts?.['shareA'];
    const work = share === undefined || !facts?.['work'] ? '' : ` ${w.shares(Math.round(100 * share))}`;
    const high = event === 'toss' && facts?.['height'] ? ` ${w.tossed(facts['height'])}` : '';
    return (success ? w.attemptWon(amount(seconds)) : w.attemptLost(failed ? (w.why[failed] ?? failed) : null, amount(seconds))) + high + work;
  }
}
