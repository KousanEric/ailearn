// Six rooms, each with a few AIs that learn in the same way. All movements and numbers come from the trainer.
import type { ModelInfo } from './sim/modelInfo.ts';
import type { CrowdMember } from './stage/figure.ts';
import { LEVELS } from './sim/judge.ts';
import { RoomsStage } from './stage/roomsStage.ts';
import { type LiveAi, type LiveStatus, type RecordedView, decodeFloats } from './train/exported.ts';
import { STRATEGIES, STRATEGY_IDS } from './train/strategies.ts';
import { MiniCurves } from './ui/miniCurves.ts';
import { EN } from './ui/words.ts';

const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const getJson = async <T>(path: string): Promise<T> => {
  const r = await fetch(`/live-data/${path}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return (await r.json()) as T;
};

interface Playing {
  generation: number;
  passed: number;
  of: number;
  attempts: { frames: Float32Array; count: number; duration: number; result: string }[];
}
interface Seat {
  name: string;
  member: CrowdMember;
  title: HTMLElement;
  line: HTMLElement;
  practice: HTMLElement;
  view: Playing | null;
  /** Newer movements, shown from the next attempt on, together with their own numbers. */
  next: Playing | null;
  loading: number;
  attempt: number;
  since: number;
}

function decode(v: RecordedView, nq: number): Playing {
  return {
    generation: v.generation,
    passed: v.passed,
    of: v.of,
    attempts: v.attempts.map((a) => {
      const frames = decodeFloats(a.frames);
      const why = a.success ? 'Goal reached' : a.failed ? (EN.why[a.failed] ?? a.failed) : `time is up, held ${a.seconds.toFixed(1)} s`;
      return { frames, count: frames.length / nq, duration: a.duration, result: why[0]?.toUpperCase() + why.slice(1) };
    }),
  };
}

async function main(): Promise<void> {
  el('goal').textContent = String(LEVELS[1].minTiltDeg);
  let status = await getJson<LiveStatus>('status');
  const info = await getJson<ModelInfo>('model');
  const perRoom = Math.max(...status.ais.map((a) => a.number));
  const viewBoxes: HTMLElement[] = [];
  const curves: MiniCurves[] = [];
  const seatText: { name: string; title: HTMLElement; line: HTMLElement; practice: HTMLElement }[] = [];
  STRATEGY_IDS.forEach((id, r) => {
    const s = STRATEGIES[id];
    const room = document.createElement('article');
    const h = document.createElement('h2');
    h.textContent = `Room ${r + 1}: ${s.name}`;
    const p = document.createElement('p');
    p.textContent = s.sentence;
    const view = document.createElement('div');
    view.className = 'view';
    const ais = document.createElement('div');
    ais.className = 'ais';
    for (let n = 1; n <= perRoom; n++) {
      const button = document.createElement('button');
      button.className = 'ai';
      const name = `${id}-s${n}`;
      button.title = 'Watch this AI up close';
      button.onclick = () => (location.href = `./live.html?ai=${name}`);
      const title = document.createElement('b');
      const line = document.createElement('span');
      const practice = document.createElement('span');
      title.textContent = `AI ${n}`;
      button.append(title, line, practice);
      ais.append(button);
      seatText.push({ name, title, line, practice });
    }
    const mini = document.createElement('div');
    mini.className = 'mini';
    room.append(h, p, view, ais, mini);
    el('rooms').append(room);
    viewBoxes.push(view);
    curves.push(new MiniCurves(mini));
  });

  const stage = new RoomsStage(el('canvas') as HTMLCanvasElement, info, viewBoxes, perRoom);
  const seats: Seat[] = seatText.map((t, i) => ({
    ...t,
    member: (stage.crowds[Math.floor(i / perRoom)] as RoomsStage['crowds'][number]).members[i % perRoom] as CrowdMember,
    view: null,
    next: null,
    loading: -1,
    attempt: 0,
    since: 0,
  }));
  // Nobody is shown before there is a real test to show.
  for (const seat of seats) {
    seat.member.root.scale.setScalar(0);
    seat.line.textContent = 'waiting for its first test';
  }

  function numbers(): void {
    const live = status.secondsSinceUpdate < 90 && status.ais.some((a) => !a.finished);
    const learned = status.ais.filter((a) => a.learnedAt !== null).length;
    el('state').textContent = live ? 'Training live.' : status.ais.every((a) => a.finished) ? 'Training finished.' : 'Training stopped.';
    el('progress').textContent = `${learned} of ${status.ais.length} AIs have learned it. ${status.ais.reduce((n, a) => n + a.attempts, 0).toLocaleString('en')} attempts so far.`;
    document.body.dataset['attempts'] = String(status.ais.reduce((n, a) => n + a.attempts, 0));
    STRATEGY_IDS.forEach((id, r) => curves[r]?.update(status.ais.filter((a) => a.strategy === id)));
    for (const seat of seats) {
      const ai = status.ais.find((a) => a.name === seat.name);
      if (!ai) continue;
      seat.practice.textContent = practice(ai);
      if (!seat.view && ai.tests.length) seat.line.textContent = 'loading its latest test';
    }
  }
  const practice = (a: LiveAi): string =>
    a.learnedAt !== null
      ? `Learned it after ${a.simHours.toFixed(1)} h`
      : a.finished
        ? `Not learned in ${a.simHours.toFixed(0)} h`
        : `Now gen ${a.generation}, test at ${(Math.floor(a.generation / 10) + 1) * 10}`;

  async function poll(): Promise<void> {
    try {
      status = await getJson<LiveStatus>('status');
      numbers();
      for (const seat of seats) {
        const newest = status.ais.find((a) => a.name === seat.name)?.tests.at(-1)?.generation ?? -1;
        if (newest <= seat.loading) continue;
        seat.loading = newest;
        const v = await getJson<RecordedView>(`view/${seat.name}`).catch(() => null);
        if (v) seat.next = decode(v, info.nq);
        else seat.loading = -1;
      }
    } catch {
      el('state').textContent = 'No connection to the trainer.';
    }
    setTimeout(poll, 3000);
  }

  let last = 0;
  function draw(now: number): void {
    requestAnimationFrame(draw);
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
          // Title and movements change together: both belong to the same brain.
          seat.title.textContent = `AI ${seat.name.split('-s')[1]}: gen ${seat.view.generation}, ${Math.round((100 * seat.view.passed) / seat.view.of)}%`;
        }
        seat.attempt = (seat.attempt + 1) % (seat.view as Playing).attempts.length;
        seat.since = now;
      }
      const a = seat.view?.attempts[seat.attempt];
      if (!a) continue;
      const t = (now - seat.since) / 1000;
      const f = Math.max(0, Math.min(a.count - 1, t * 30));
      const i = Math.floor(f);
      const at = (k: number): Float32Array => a.frames.subarray(k * info.nq, (k + 1) * info.nq);
      seat.member.pose(at(i), at(Math.min(i + 1, a.count - 1)), f - i);
      const text = t < a.duration ? `${t.toFixed(1)} s into this try` : a.result;
      if (seat.line.textContent !== text) seat.line.textContent = text;
    }
    stage.render();
    document.body.dataset['frames'] = String(Number(document.body.dataset['frames'] ?? 0) + 1);
  }
  numbers();
  void poll();
  requestAnimationFrame(draw);
}
main().catch((e: unknown) => (el('state').textContent = `Could not start: ${String(e)}`));
