// The rooms, each with a few AIs that practise in the same way. All movements and numbers come from the trainer.
import { EVENTS, EVENT_GROUPS, type EventId, unitOf } from './sim/events.ts';
import { isBattle } from './sim/battles.ts';
import type { ModelInfo } from './sim/modelInfo.ts';
import type { CrowdMember } from './stage/figure.ts';
import { loadBones } from './stage/bones.ts';
import { RoomsStage } from './stage/roomsStage.ts';
import { ALGORITHM_IDS, type AlgorithmId } from './train/algorithms/index.ts';
import { FINALS } from './train/compare.ts';
import type { DuelStatus } from './train/duelHistory.ts';
import { type LiveAi, type LiveStatus, type RecordedView, decodeFloats } from './train/exported.ts';
import { MiniCurves } from './ui/miniCurves.ts';
import { showStandings } from './ui/standings.ts';
import { showFindings } from './ui/findings.ts';
import { LIVE, choice, getJson, showNav } from './ui/site.ts';

const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
let words = choice.words;
/** Whoever tries these at home may get hurt. The page says that they are only a simulation. */
const RISKY: readonly EventId[] = ['chair', 'duel', 'roll', 'toss'];

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

interface Playing {
  generation: number;
  passed: number;
  of: number;
  attempts: { frames: Float32Array; count: number; duration: number }[];
}
interface Seat {
  id: AlgorithmId;
  number: number;
  member: CrowdMember;
  hold: HTMLElement;
  view: Playing | null;
  /** Newer movements, shown from the next attempt on, together with their own numbers. */
  next: Playing | null;
  /** The AI and the generation whose movements were asked for last. */
  loading: string;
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
  // Every event has its own rooms. ?event=backs opens them.
  const events = await getJson<EventId[]>('index');
  const asked = new URLSearchParams(location.search).get('event') as EventId;
  const event = events.includes(asked) ? asked : (events[0] ?? 'chair');
  const from = `${event}/`;
  let status = await getJson<LiveStatus>(`${from}status`);
  const [info, bones] = await Promise.all([getJson<ModelInfo>(`${from}model`), loadBones('crowd')]);
  const amount = (n: number): string => words.amount(n, unitOf(event, 1));
  const levels = Object.keys(EVENTS[event].goal).length;
  const climbs = event !== 'chair';
  /** Pure luck gets no room. It is the control group: a grey line in every curve and the last line of the standings. */
  const rooms = ALGORITHM_IDS.filter((id) => id !== 'luck' && status.ais.some((a) => a.strategy === id));
  /** Who is in a room. The rooms of a duel have different numbers, because some AIs only came in a later round. */
  const numbersOf = (id: AlgorithmId): number[] => status.ais.filter((a) => a.strategy === id).map((a) => a.number).sort((a, b) => a - b);
  /** At most five next to each other, or nobody could see what they do. Ten AIs get two pictures, one above the other. */
  const PER_VIEW = Math.min(5, Math.max(...rooms.map((id) => numbersOf(id).length)));
  const aiOf = (id: AlgorithmId, n: number): LiveAi | undefined => status.ais.find((a) => a.strategy === id && a.number === n);
  const viewBoxes: HTMLElement[] = [];
  const curves: MiniCurves[] = [];
  const summaries: HTMLElement[] = [];
  const texts: (() => void)[] = []; // everything that changes with the language
  const holds: { id: AlgorithmId; number: number; hold: HTMLElement; view: number; place: number }[] = [];
  rooms.forEach((id) => {
    const room = make('article');
    const h = make('h2');
    const sentence = make('p', '', 'way');
    const differs = make('p', '', 'differs');
    texts.push(() => {
      const way = words.ways[id];
      h.replaceChildren(`${way.name} `, make('small', `${way.short}, ${way.full}`));
      sentence.textContent = way.sentence;
      differs.textContent = way.differs;
    });
    const numbers = numbersOf(id);
    const rows = Array.from({ length: Math.ceil(numbers.length / PER_VIEW) }, (_, r) => numbers.slice(r * PER_VIEW, (r + 1) * PER_VIEW));
    const pictures = rows.flatMap((row) => {
      const view = make('div', '', 'view');
      const ais = make('div', '', 'ais');
      ais.style.gridTemplateColumns = `repeat(${PER_VIEW}, minmax(0, 1fr))`;
      row.forEach((n, i) => {
        const button = make('button', '', 'ai');
        const name = (): string => aiOf(id, n)?.name ?? `${id}-s${n}`;
        texts.push(() => (button.title = words.rooms.watch));
        button.onclick = () => (location.href = LIVE ? `./live.html?event=${event}&ai=${name()}` : `./train.html?watch=${event}-${name()}`);
        const hold = make('b', '…');
        button.append(hold, make('span', `AI ${n}`));
        ais.append(button);
        holds.push({ id, number: n, hold, view: viewBoxes.length, place: i });
      });
      viewBoxes.push(view);
      return [view, ais];
    });
    const mini = make('div', '', 'mini');
    const summary = make('p');
    room.append(h, sentence, differs, ...pictures, summary, mini);
    el('rooms').append(room);
    summaries.push(summary);
    curves.push(new MiniCurves(mini, EVENTS[event].goal[1]));
  });

  const standings = make('article', '', 'standings');
  // The result comes first: who only has a minute should not have to look for it.
  if (rooms.length > 1) el('rooms').prepend(standings);
  else el('rooms').className = 'alone';

  const stage = new RoomsStage(el('canvas') as HTMLCanvasElement, event, info, bones, viewBoxes, PER_VIEW);
  const seats: Seat[] = holds.map(({ id, number, hold, view, place }) => ({
    id,
    number,
    hold,
    member: (stage.crowds[view] as RoomsStage['crowds'][number]).members[place] as CrowdMember,
    view: null,
    next: null,
    loading: '',
    attempt: 0,
    since: 0,
  }));
  for (const crowd of stage.crowds) for (const m of crowd.members) m.root.scale.setScalar(0); // nobody is shown before there is a real test to show

  function write(): void {
    const w = words.rooms;
    const ago = status.secondsSinceUpdate;
    const over = status.ais.length > 0 && status.ais.every((a) => a.finished);
    el('state').textContent = over ? w.finished : !LIVE ? w.stopped : ago < 90 ? w.live : (ago < 900 ? w.asOf : w.silent)(Math.round(ago / 60));
    const attempts = status.ais.reduce((n, a) => n + a.attempts, 0);
    el('progress').textContent = w.attempts(attempts);
    document.body.dataset['attempts'] = String(attempts);
    const luck = status.ais.filter((a) => a.strategy === 'luck');
    showStandings(standings, luck.length ? [...rooms, 'luck'] : rooms, status.ais, words, words.careful[event]);
    rooms.forEach((id, r) => {
      const ais = status.ais.filter((a) => a.strategy === id);
      const summary = summaries[r] as HTMLElement;
      if (climbs) {
        const hours = (a: LiveAi): number => a.climb?.hours ?? 0;
        const most = Math.max(10, 10 * Math.ceil(Math.max(...status.ais.map(hours)) / 10));
        curves[r]?.updateHeights(ais, levels, most, words.heights.unit, w.axis);
        summary.textContent = `${words.heights.summary(Math.max(0, ...ais.map((a) => a.climb?.passed.length ?? 0)))}${words.gap}${words.heights.practised(Math.min(...ais.map(hours)), Math.max(...ais.map(hours)))}`;
        return;
      }
      curves[r]?.update(ais, luck, words.ways.luck.name, w.axis, amount);
      if (!ais.length) return void (summary.textContent = w.nobody);
      const least = Math.min(...ais.map((a) => (a.finished ? Infinity : a.simHours)));
      const learned = ais.filter((a) => a.learnedAt !== null).length;
      summary.textContent = `${w.learned(learned, ais.length)}${words.gap}${learned === ais.length ? '' : least < Infinity ? w.practised(least, +(ais[0]?.budgetHours ?? 0).toFixed(1)) : w.over}`;
    });
    // Only a final has the control group and answers questions. The qualifiers before it choose the five and nothing else.
    const final = event === 'chair' || luck.length ? FINALS[event] : undefined;
    el('findings').hidden = !final;
    el('meaning').hidden = !final;
    (el('meaning').firstElementChild as HTMLElement).textContent = w.meaning;
    if (final) showFindings(el('findings'), final, status.ais, words);
  }
  function speak(): void {
    document.documentElement.lang = words.code;
    const { task, alone } = words.events[event];
    const single = rooms.length === 1 ? alone : undefined;
    document.title = `${words.title} · ${single?.title ?? words.rooms.title}`;
    el('title').textContent = single?.title ?? words.rooms.title;
    el('intro').textContent = [single ? words.rooms.task(task) : words.rooms.intro(task), climbs ? words.heights.intro(levels) : '', single?.why].filter(Boolean).join(words.gap);
    el('found').textContent = single?.found ?? '';
    el('found').hidden = !single;
    el('note').textContent = `${climbs ? words.heights.note : words.rooms.note}${RISKY.includes(event) ? `${words.gap}${words.safety}` : ''}`;
    el('events').replaceChildren(
      ...(Object.keys(EVENT_GROUPS) as (keyof typeof EVENT_GROUPS)[]).flatMap((group) => {
        const links = EVENT_GROUPS[group].filter((e) => events.includes(e)).map((e) => {
          const link = Object.assign(make('a', words.events[e].name), { href: `?event=${e}` });
          if (e === event) link.setAttribute('aria-current', 'page');
          return link;
        });
        const box = make('span');
        box.append(make('small', words.groups[group]), ...links);
        return links.length ? [box] : [];
      }),
    );
    el('events').hidden = events.length < 2;
    showNav(el('bar'), 'rooms', words, (next) => {
      words = next;
      speak();
    });
    if (isBattle(event)) {
      el('matches-link').textContent = words.duels.title[event];
      el('league-link').textContent = words.league.title[event];
    }
    for (const t of texts) t();
    write();
  }
  /** Links to the matches and to the league, as soon as there are any. */
  async function fights(): Promise<void> {
    if (!isBattle(event)) return;
    const there = async (kind: 'matches' | 'league'): Promise<boolean> => {
      const r = await fetch(LIVE ? `/live-data/${event}/${kind === 'matches' ? 'matches' : 'league/index'}` : `${import.meta.env.BASE_URL}${kind}/${event}/index.json`);
      return r.ok && (kind === 'league' || ((await r.json()) as DuelStatus).ais.length > 0);
    };
    for (const kind of ['matches', 'league'] as const) {
      const link = el(`${kind}-link`) as HTMLAnchorElement;
      link.href = `./${kind}.html?event=${event}`;
      link.hidden = !(await there(kind).catch(() => false));
      if (!link.hidden) el('fights').hidden = false;
    }
  }
  void fights();

  async function poll(): Promise<void> {
    try {
      status = await getJson<LiveStatus>(`${from}status`);
      // Somebody new has begun to practise. The rooms are built once, so begin again with everybody in them.
      if (LIVE && status.ais.some((a) => a.strategy !== 'luck' && !seats.some((s) => s.id === a.strategy && s.number === a.number))) return location.reload();
      write();
      const queue = [...seats];
      const load = async (): Promise<void> => {
        for (let seat = queue.shift(); seat; seat = queue.shift()) {
          const ai = aiOf(seat.id, seat.number);
          const newest = ai?.tests.at(-1);
          if (!ai || !newest) continue;
          const key = `${ai.name} ${newest.generation}`;
          if (key === seat.loading) continue;
          seat.loading = key;
          const v = await getJson<RecordedView>(`${from}view/${ai.name}`).catch(() => null);
          if (v) seat.next = decode(v, info.nq);
          else seat.loading = '';
        }
      };
      await Promise.all(Array.from({ length: 6 }, load)); // one by one, a visitor would look at empty rooms for a long time
    } catch {
      el('state').textContent = words.rooms.noConnection;
    }
    if (LIVE) setTimeout(poll, 4000);
  }

  /**
   * Every number stands below its own figure. In a wide picture the camera leaves room at the sides, and evenly spaced
   * numbers would be far from their figures. If they are near enough, they stay evenly spaced, which is easier to read.
   */
  function align(): void {
    viewBoxes.forEach((_, view) => {
      const row = holds.filter((h) => h.view === view).map(({ hold, place }) => {
        const button = hold.parentElement as HTMLElement;
        const box = button.parentElement as HTMLElement;
        const at = stage.places[view]?.[place];
        return { button, shift: at === undefined ? 0 : Math.round(at * box.clientWidth - (button.offsetLeft - box.offsetLeft + button.offsetWidth / 2)) };
      });
      const far = row.some(({ button, shift }) => Math.abs(shift) > button.offsetWidth / 4);
      for (const { button, shift } of row) {
        const move = far ? `translateX(${shift}px)` : '';
        if (button.style.transform !== move) button.style.transform = move;
      }
    });
  }

  // ?still: draw three pictures as soon as everybody is there, then stop (for screenshots on slow computers).
  // Not one: a fault once appeared only from the second picture on.
  const still = new URLSearchParams(location.search).has('still');
  let last = 0;
  let drawn = 0;
  function draw(now: number): void {
    const tested = seats.filter((s) => aiOf(s.id, s.number)?.tests.length).length;
    if (still && seats.filter((s) => s.next || s.view).length < tested) return void setTimeout(() => draw(performance.now()), 300);
    if (!still || ++drawn < 3) requestAnimationFrame(draw);
    if (!still && now - last < 31) return; // 30 pictures a second, to leave the processor to the training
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
          const ai = aiOf(seat.id, seat.number);
          const test = ai?.tests.find((t) => t.generation === seat.view?.generation);
          seat.hold.textContent = ai?.climb ? words.heights.count(ai.climb.passed.length, levels) : test ? amount(test.median) : '…';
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
    if (event !== 'race') align(); // runners move through the picture, and their numbers should not
    document.body.dataset['frames'] = String(Number(document.body.dataset['frames'] ?? 0) + 1);
    document.body.dataset['shown'] = String(seats.filter((s) => s.view).length);
  }
  speak();
  void poll();
  requestAnimationFrame(draw);
}
main().catch((e: unknown) => (el('state').textContent = `Could not start: ${String(e)}`));
