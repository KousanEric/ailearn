// Everybody who practises in one way, next to each other in the gym. The movements are those of their latest test, exactly as
// it was simulated, and the number below each of them belongs to the same brain.
import type { EventId } from '../sim/events.ts';
import type { ModelInfo } from '../sim/modelInfo.ts';
import { loadBones } from '../stage/bones.ts';
import type { CrowdMember } from '../stage/figure.ts';
import { RoomsStage } from '../stage/roomsStage.ts';
import type { AlgorithmId } from '../train/algorithms/index.ts';
import { type LiveAi, type RecordedView, decodeFloats } from '../train/exported.ts';
import { getJson } from './site.ts';

interface Try {
  frames: Float32Array;
  count: number;
  duration: number;
}
interface Seat {
  member: CrowdMember;
  result: HTMLElement;
  tries: Try[];
  now: number;
  since: number;
}

export class Ten {
  paused = false;
  private readonly seats: Seat[] = [];
  private readonly stage: RoomsStage;
  private readonly nq: number;
  private readonly event: EventId;
  private readonly amount: (seconds: number) => string;
  /** Counts how often another room was chosen, so that a slow answer for an earlier choice is thrown away. */
  private turn = 0;
  private clock = 0;
  private last = 0;

  /** `box` gets one row of pictures and numbers for every `perRow` AIs. `look`: see RoomsStage. */
  static async open(event: EventId, canvas: HTMLCanvasElement, box: HTMLElement, count: number, perRow: number, amount: (seconds: number) => string, look?: number): Promise<Ten> {
    const [info, bones] = await Promise.all([getJson<ModelInfo>(`${event}/model`), loadBones('crowd')]);
    const views: HTMLElement[] = [];
    const results: HTMLElement[] = [];
    for (let first = 0; first < count; first += perRow) {
      const view = Object.assign(document.createElement('div'), { className: 'gym' });
      const row = Object.assign(document.createElement('div'), { className: 'seconds' });
      for (let i = first; i < first + perRow; i++) {
        const b = document.createElement('b');
        row.append(b);
        if (i < count) results.push(b);
      }
      view.append(row);
      views.push(view);
    }
    box.replaceChildren(...views);
    return new Ten(event, new RoomsStage(canvas, event, info, bones, views, perRow, look), info.nq, results, amount);
  }

  private constructor(event: EventId, stage: RoomsStage, nq: number, results: HTMLElement[], amount: (seconds: number) => string) {
    [this.event, this.stage, this.nq, this.amount] = [event, stage, nq, amount];
    const members = stage.crowds.flatMap((c) => c.members);
    for (const m of members) m.root.scale.setScalar(0); // nobody is shown before there is a real test to show
    results.forEach((result, i) => this.seats.push({ member: members[i]!, result, tries: [], now: 0, since: 0 }));
    requestAnimationFrame((t) => this.draw(t));
  }

  /** Shows everybody of this room. Whoever is ready first begins first. */
  async show(id: AlgorithmId, ais: readonly LiveAi[]): Promise<void> {
    const turn = ++this.turn;
    const mine = ais.filter((a) => a.strategy === id).sort((a, b) => a.number - b.number);
    await Promise.all(
      this.seats.map(async (seat, i) => {
        seat.tries = [];
        seat.member.root.scale.setScalar(0);
        seat.result.textContent = '';
        const ai = mine[i];
        if (!ai) return;
        const v = await getJson<RecordedView>(`${this.event}/view/${ai.name}`);
        if (turn !== this.turn) return;
        const test = ai.tests.find((t) => t.generation === v.generation);
        seat.tries = v.attempts.map((a) => {
          const frames = decodeFloats(a.frames);
          return { frames, count: frames.length / this.nq, duration: a.duration };
        });
        seat.now = 0;
        seat.since = this.clock;
        seat.member.root.scale.setScalar(1);
        seat.result.textContent = test ? this.amount(test.median) : '';
      }),
    );
  }

  private draw(t: number): void {
    requestAnimationFrame((next) => this.draw(next));
    if (t - this.last < 31) return; // 30 pictures a second are enough, and keep an old laptop cool
    // A page in the background gets no pictures. The clock stands still meanwhile, as it does while somebody has paused.
    if (!this.paused) this.clock += Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    const { nq, clock } = this;
    for (const seat of this.seats) {
      if (!seat.tries.length) continue;
      if (clock - seat.since > seat.tries[seat.now]!.duration + 1.5) {
        seat.now = (seat.now + 1) % seat.tries.length;
        seat.since = clock;
      }
      const a = seat.tries[seat.now]!;
      const f = Math.min(a.count - 1, (clock - seat.since) * 30);
      const i = Math.floor(f);
      const at = (k: number): Float32Array => a.frames.subarray(k * nq, (k + 1) * nq);
      seat.member.pose(at(i), at(Math.min(i + 1, a.count - 1)), f - i);
    }
    this.stage.render();
    this.stage.places.flat().forEach((x, i) => {
      const at = `${(100 * x).toFixed(1)}%`;
      const { result } = this.seats[i] ?? {};
      if (result && result.style.left !== at) result.style.left = at;
    });
    document.body.dataset['shown'] = String(this.seats.filter((s) => s.tries.length).length);
  }
}
