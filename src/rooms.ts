// Five rooms, each with a few AIs that practise in the same way. All movements and numbers come from the trainer.
import { LEVELS } from './sim/judge.ts';
import type { ModelInfo } from './sim/modelInfo.ts';
import type { CrowdMember } from './stage/figure.ts';
import { loadBones } from './stage/bones.ts';
import { RoomsStage } from './stage/roomsStage.ts';
import { ALGORITHM_IDS } from './train/algorithms/index.ts';
import { type LiveAi, type LiveStatus, type RecordedView, decodeFloats } from './train/exported.ts';
import { MiniCurves } from './ui/miniCurves.ts';
import { EN } from './ui/words.ts';

const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const getJson = async <T>(path: string): Promise<T> => {
  const r = await fetch(`/live-data/${path}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return (await r.json()) as T;
};
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

interface Playing {
  generation: number;
  passed: number;
  of: number;
  attempts: { frames: Float32Array; count: number; duration: number }[];
}
interface Seat {
  name: string;
  member: CrowdMember;
  hold: HTMLElement;
  view: Playing | null;
  /** Newer movements, shown from the next attempt on, together with their own numbers. */
  next: Playing | null;
  loading: number;
  attempt: number;
  since: number;
}

function decode(v: RecordedView, nq: number): Playing {
  const attempts = v.attempts.map((a) => {
    const frames = decodeFloats(a.frames);
    return { frames, count: frames.length / nq, duration: a.duration };
  });
  return { generation: v.generation, passed: v.passed, of: v.of, attempts };
}

async function main(): Promise<void> {
  el('goal').textContent = String(LEVELS[1].minTiltDeg);
  let status = await getJson<LiveStatus>('status');
  const [info, bones] = await Promise.all([getJson<ModelInfo>('model'), loadBones('crowd')]);
  const numbers = [...new Set(status.ais.map((a) => a.number))].sort((a, b) => a - b);
  const viewBoxes: HTMLElement[] = [];
  const curves: MiniCurves[] = [];
  const summaries: HTMLElement[] = [];
  const holds: { name: string; hold: HTMLElement }[] = [];
  ALGORITHM_IDS.forEach((id, r) => {
    const way = EN.ways[id];
    const room = make('article');
    const h = make('h2', `${r + 1}. ${way.name} `);
    h.append(make('small', `${way.short}, ${way.full}`));
    const view = make('div', '', 'view');
    const ais = make('div', '', 'ais');
    numbers.forEach((n, i) => {
      const button = make('button', '', 'ai');
      const name = `${id}-s${n}`;
      button.title = 'Watch this AI up close';
      button.onclick = () => (location.href = `./live.html?ai=${name}`);
      const hold = make('b', '…');
      button.append(hold, make('span', `AI ${i + 1}`));
      ais.append(button);
      holds.push({ name, hold });
    });
    const mini = make('div', '', 'mini');
    const summary = make('p');
    room.append(h, make('p', way.sentence, 'way'), make('p', way.differs, 'differs'), view, ais, summary, mini);
    el('rooms').append(room);
    viewBoxes.push(view);
    summaries.push(summary);
    curves.push(new MiniCurves(mini));
  });

  const perRoom = numbers.length;
  const stage = new RoomsStage(el('canvas') as HTMLCanvasElement, info, bones, viewBoxes, perRoom);
  const seats: Seat[] = holds.map((t, i) => ({
    ...t,
    member: (stage.crowds[Math.floor(i / perRoom)] as RoomsStage['crowds'][number]).members[i % perRoom] as CrowdMember,
    view: null,
    next: null,
    loading: -1,
    attempt: 0,
    since: 0,
  }));
  for (const seat of seats) seat.member.root.scale.setScalar(0); // nobody is shown before there is a real test to show
  const aiOf = (name: string): LiveAi | undefined => status.ais.find((a) => a.name === name);

  function write(): void {
    const live = status.secondsSinceUpdate < 90 && status.ais.some((a) => !a.finished);
    el('state').textContent = live ? 'Training live.' : status.ais.every((a) => a.finished) ? 'Training finished.' : 'Training stopped.';
    const attempts = status.ais.reduce((n, a) => n + a.attempts, 0);
    el('progress').textContent = `${attempts.toLocaleString('en')} attempts so far.`;
    document.body.dataset['attempts'] = String(attempts);
    ALGORITHM_IDS.forEach((id, r) => {
      const ais = status.ais.filter((a) => a.strategy === id);
      curves[r]?.update(ais);
      if (!ais.length) return void ((summaries[r] as HTMLElement).textContent = 'Nobody practises here yet.');
      const least = Math.min(...ais.map((a) => (a.finished ? Infinity : a.simHours)));
      const learned = ais.filter((a) => a.learnedAt !== null).length;
      (summaries[r] as HTMLElement).textContent = `${learned} of ${ais.length} have learned it. ${least < Infinity ? `Practised ${least.toFixed(1)} of ${+(ais[0]?.budgetHours ?? 0).toFixed(1)} hours.` : 'Practice is over.'}`;
    });
  }

  async function poll(): Promise<void> {
    try {
      status = await getJson<LiveStatus>('status');
      write();
      for (const seat of seats) {
        const newest = aiOf(seat.name)?.tests.at(-1)?.generation ?? -1;
        if (newest <= seat.loading) continue;
        seat.loading = newest;
        const v = await getJson<RecordedView>(`view/${seat.name}`).catch(() => null);
        if (v) seat.next = decode(v, info.nq);
        else seat.loading = -1;
      }
    } catch {
      el('state').textContent = 'No connection to the trainer.';
    }
    setTimeout(poll, 4000);
  }

  // ?still: draw one picture as soon as everybody is there, then stop (for screenshots on slow computers).
  const still = new URLSearchParams(location.search).has('still');
  let last = 0;
  function draw(now: number): void {
    const tested = status.ais.filter((a) => a.tests.length).length;
    if (still && seats.filter((s) => s.next || s.view).length < tested) return void setTimeout(() => draw(performance.now()), 300);
    if (!still) requestAnimationFrame(draw);
    if (now - last < 31) return; // 30 pictures a second, to leave the processor to the training
    last = now;
    for (const seat of seats) {
      const done = seat.view?.attempts[seat.attempt];
      const over = !done || (now - seat.since) / 1000 > done.duration + 1.5;
      if (over && (seat.next || seat.view)) {
        if (seat.next) {
          seat.view = seat.next;
          seat.member.root.scale.setScalar(1);
          seat.next = null;
          seat.attempt = -1;
          // The number and the movements change together: both belong to the same brain.
          const test = aiOf(seat.name)?.tests.find((t) => t.generation === seat.view?.generation);
          seat.hold.textContent = test ? `${test.median.toFixed(1)} s` : '…';
        }
        seat.attempt = (seat.attempt + 1) % (seat.view as Playing).attempts.length;
        seat.since = now;
      }
      const a = seat.view?.attempts[seat.attempt];
      if (!a) continue;
      const f = Math.max(0, Math.min(a.count - 1, ((now - seat.since) / 1000) * 30));
      const i = Math.floor(f);
      const at = (k: number): Float32Array => a.frames.subarray(k * info.nq, (k + 1) * info.nq);
      seat.member.pose(at(i), at(Math.min(i + 1, a.count - 1)), f - i);
    }
    stage.render();
    document.body.dataset['frames'] = String(Number(document.body.dataset['frames'] ?? 0) + 1);
    document.body.dataset['shown'] = String(seats.filter((s) => s.view).length);
  }
  write();
  void poll();
  requestAnimationFrame(draw);
}
main().catch((e: unknown) => (el('state').textContent = `Could not start: ${String(e)}`));
