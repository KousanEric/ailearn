// The league of the hopping duel or (?event=roll) of log rolling: a table of who is the best, and a room for every two AIs.
// Every match on this page is simulated here and now, from the same brains and the same starts as the ones that count.
import { placeFor } from './sim/attempt.ts';
import { BATTLES, type Fight, battleOf } from './sim/battles.ts';
import { loadBones } from './stage/bones.ts';
import { LeagueStage } from './stage/leagueStage.ts';
import { BEGINNER, type League, type Player, type Room, closeToLeader, forgot, leagueStrength, progress, score, table } from './train/league.ts';
import { EN, ZH, type Words } from './ui/words.ts';
import type { Answer, Ask, Brain } from './workers/match.worker.ts';

const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const LIVE = import.meta.env.DEV;
const event = battleOf(location.search);
const getJson = async <T>(name: string): Promise<T | null> => {
  const r = await fetch(LIVE ? `/live-data/${event}/league/${name}` : `${import.meta.env.BASE_URL}league/${event}/${name}.json`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return (await r.json()) as T;
};
/** The language is shared with the other pages. */
function choice(change: Record<string, unknown> = {}): Record<string, unknown> {
  try {
    const now = { ...(JSON.parse(localStorage.getItem('choice') ?? '{}') as Record<string, unknown>), ...change };
    if (Object.keys(change).length) localStorage.setItem('choice', JSON.stringify(now));
    return now;
  } catch {
    return change;
  }
}
let words: Words = choice()['lang'] === 'zh' ? ZH : EN;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

interface Showing {
  /** Which of the room's matches it is. */
  index: number;
  /** What this browser has calculated so far, with the first AI of the room always in the first body, whatever end of the ring it began at. */
  frames: Float32Array[];
  /** null as long as it is not over. */
  match: Fight | null;
  seconds: number;
}
interface Ring {
  room: Room;
  view: HTMLElement;
  text: HTMLElement;
  next: number;
  asked: boolean;
  showing: Showing | null;
}
/** Seconds to look at the end of a match before the next one begins. */
const REST = 1.6;

/** Both bodies are the same, so whoever began at the other end simply changes bodies, not places. The log comes first and stays. */
function turned(frame: Float32Array): Float32Array {
  const first = event === 'roll' ? 1 : 0;
  const half = (frame.length - first) / 2;
  const out = Float32Array.from(frame);
  out.set(frame.subarray(first + half), first);
  out.set(frame.subarray(first, first + half), first + half);
  return out;
}

async function main(): Promise<void> {
  const league = await getJson<League>('index');
  const limit = league?.matchTime ?? BATTLES[event].firstTime;
  const players = new Map(league?.players.map((p) => [p.name, p]));
  const short = (p: Player): string => `${words.ways[p.strategy].short} ${p.number}`;
  const nameOf = (name: string): string => short(players.get(name)!);
  const rings: Ring[] = [];
  const texts: (() => void)[] = [];

  function drawTable(): void {
    if (!league) return;
    const w = words.league;
    const gap = words === EN ? ' ' : ''; // between two sentences
    const lines = table([...players.keys()], league.rooms);
    const strength = leagueStrength(league.rooms, league.control);
    const row = (cells: (string | HTMLElement)[], tag: 'td' | 'th' = 'td', className = ''): HTMLElement => {
      const tr = make('tr', '', className);
      tr.append(...cells.map((c) => {
        const cell = make(tag);
        cell.append(c);
        return cell;
      }));
      return tr;
    };
    el('table').replaceChildren(
      row(['', w.ai, w.points, w.record, w.strength], 'th'),
      ...lines.map((l, i) => {
        const p = players.get(l.name)!;
        const who = make('span');
        who.append(make('b', short(p)), ` ${words.ways[p.strategy].name}`);
        const s = strength.get(l.name)!;
        return row([String(i + 1), who, make('b', String(l.points)), `${l.won}, ${l.drawn}, ${l.lost}`, `${Math.round(s.points)} ± ${Math.round(s.giveOrTake)}`]);
      }),
      row(['', w.untrained, '', '', String(Math.round(strength.get(BEGINNER)!.points))], 'td', 'control'),
    );
    const close = closeToLeader(lines, league.rooms);
    const leader = nameOf(lines[0]!.name);
    el('verdict').textContent = close.length ? w.unsure(leader, close.map(nameOf)) : w.best(leader);
    const chosen = league.groups.flatMap((g) => {
      const p = league.players.find((x) => x.strategy === g.strategy);
      return p ? [w.chosen(short(p), g.players.length)] : [];
    });
    const list = (ids: readonly (keyof Words['ways'])[]): string[] => ids.map((id) => words.ways[id].short);
    const { failed = [], practising = [] } = league.absent ?? {};
    el('chosen').textContent = [...chosen, failed.length ? w.failed(list(failed)) : '', practising.length ? w.practising(list(practising)) : ''].filter(Boolean).join(gap);
    // Did the matches help? This is about everybody who has fought, not only about the players of the league.
    const everybody = new Map([...league.groups.flatMap((g) => g.players), ...league.players].map((p) => [p.name, p]));
    const before = league.before ?? [];
    el('before').hidden = before.length === 0;
    if (!before.length) return;
    el('before-title').textContent = w.before;
    const { alone } = league;
    const called = (name: string): string => short(everybody.get(name)!);
    el('before-note').textContent = [w.beforeNote(before[0]!.matches.length), alone ? w.aloneNote(alone.tries, forgot(alone).map(called)) : ''].join(gap);
    const share = (r: Room): number => ((s) => (s.a + s.drawn / 2) / Math.max(1, s.a + s.b + s.drawn))(score([r]));
    el('before-table').replaceChildren(
      row([w.ai, w.nowIs, w.record, ...(alone ? [w.alone] : [])], 'th'),
      ...[...before].sort((x, y) => share(y) - share(x)).map((r) => {
        const s = score([r]);
        return row([make('b', called(r.a)), w.progress[progress(r)], `${s.a}, ${s.drawn}, ${s.b}`, ...(alone ? [`${Math.round((100 * alone.passed[r.a]!) / alone.tries)}%`] : [])]);
      }),
    );
  }
  function speak(): void {
    const w = words.league;
    document.documentElement.lang = words.code;
    document.title = `${words.title} · ${w.title[event]}`;
    el('title').textContent = w.title[event];
    el('intro').textContent = league ? w.intro(league.players.length, league.rooms.length, league.rooms[0]?.matches.length ?? 0) : w.nobody;
    el('trial').textContent = league?.basics ? w.trial : '';
    el('rule').textContent = league ? w.rule(limit) : '';
    el('now').textContent = league ? w.now : '';
    el('safety').textContent = words.safety;
    el('language').textContent = words.other;
    el('rooms-link').textContent = words.duels.basics;
    el('matches-link').textContent = w.generations;
    for (const page of ['rooms', 'matches']) (el(`${page}-link`) as HTMLAnchorElement).href = `./${page}.html?event=${event}`;
    for (const t of texts) t();
    drawTable();
  }
  el('language').onclick = () => {
    words = words === EN ? ZH : EN;
    choice({ lang: words.code });
    speak();
  };

  // The fewer rooms, the larger their pictures.
  el('rooms').className = (league?.rooms.length ?? 0) <= 3 ? 'three' : (league?.rooms.length ?? 0) <= 6 ? 'six' : '';
  for (const room of league?.rooms ?? []) {
    const box = make('article');
    const heading = make('h2');
    const s = score([room]);
    texts.push(() => {
      const side = (name: string, white: boolean): HTMLElement => {
        const span = make('span');
        span.append(make('i', '', white ? 'white' : ''), nameOf(name));
        return span;
      };
      const result = make('b', `${s.a} : ${s.b}`);
      if (s.drawn) result.append(make('small', words.league.drawn(s.drawn)));
      heading.replaceChildren(side(room.a, false), result, side(room.b, true));
    });
    const view = make('button', '', 'view');
    view.onclick = () => box.classList.toggle('large');
    texts.push(() => (view.title = view.ariaLabel = words.league.larger));
    const text = make('p');
    box.append(heading, view, text);
    el('rooms').append(box);
    rings.push({ room, view, text, next: 0, asked: false, showing: null });
  }
  speak();
  if (!league) return;

  const brains = new Map(await Promise.all([...players.keys()].map(async (name): Promise<[string, Brain]> => [name, (await getJson<Brain>(name))!])));
  let stage: LeagueStage | null = null;
  const fail = (e: unknown): void => void (el('problem').textContent = String(e));
  // Two workers, so that a slow room does not hold up all the others.
  const workers = Array.from({ length: Math.min(2, rings.length) }, () => new Worker(new URL('./workers/match.worker.ts', import.meta.url), { type: 'module', name: event }));
  for (const worker of workers) {
    worker.onerror = (e) => fail(e.message || 'the physics engine did not start');
    worker.onmessage = async ({ data }: MessageEvent<Answer>) => {
      if (data.type === 'error') return fail(data.message);
      if (data.type === 'world') {
        const bones = await loadBones('crowd');
        stage ??= new LeagueStage(el('canvas') as HTMLCanvasElement, data.info, bones, event);
        return;
      }
      const ring = rings[data.ring]!;
      if (ring.asked) {
        ring.showing = { index: ring.next, frames: [], match: null, seconds: 0 };
        ring.next = (ring.next + 1) % ring.room.matches.length;
        ring.asked = false;
        document.body.dataset['showing'] = String(rings.filter((r) => r.showing).length);
      }
      const showing = ring.showing!;
      const official = ring.room.matches[showing.index]!;
      const place = placeFor(official.seed);
      showing.frames.push(...(place === 0 ? data.frames : data.frames.map(turned)));
      const match = (showing.match = data.result);
      if (!match) return;
      const winner = match.winner === null ? null : match.winner === place ? 'a' : 'b';
      if (winner !== official.winner) {
        el('problem').textContent = words.league.differs;
        document.body.dataset['different'] = String(Number(document.body.dataset['different'] ?? 0) + 1);
      }
      document.body.dataset['matches'] = String(Number(document.body.dataset['matches'] ?? 0) + 1);
    };
  }
  function ask(i: number): void {
    const { room, next } = rings[i]!;
    const { seed } = room.matches[next]!;
    const both: [Brain, Brain] = [brains.get(room.a)!, brains.get(room.b)!];
    rings[i]!.asked = true;
    workers[i % workers.length]!.postMessage({ ring: i, ask: next, brains: placeFor(seed) === 0 ? both : [both[1], both[0]], seed, limit } satisfies Ask);
  }
  function sentence({ room, showing }: Ring): string {
    const w = words.league;
    const { index, match, seconds } = showing!;
    const m = room.matches[index]!;
    const now = w.match(index + 1, room.matches.length, Math.min(seconds, match?.seconds ?? Infinity));
    if (!match || seconds < match.seconds) return now;
    if (match.void) return `${now}. ${words.duels.void}`;
    if (match.winner === null) return `${now}. ${w.draw}`;
    const a = match.winner === placeFor(m.seed);
    const why = match.losses[1 - match.winner]!;
    return `${now}. ${w.wins(nameOf(a ? room.a : room.b), words.why[why] ?? why)}`;
  }

  // ?still: every room stops after its first second, and the page is drawn three times (for screenshots on slow computers).
  const still = new URLSearchParams(location.search).has('still');
  let last = 0;
  let drawn = 0;
  function draw(now: number): void {
    const waiting = rings.some((r) => !r.showing?.match && !(r.showing && r.showing.frames.length > 30) && stage?.visible(r.view));
    if (!still || drawn < 3) requestAnimationFrame(draw);
    if (now - last < 31) return; // 30 pictures a second are enough for this many rooms
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!stage) return;
    if (!still || !waiting) stage.begin();
    rings.forEach((ring, i) => {
      if (!stage!.visible(ring.view)) return; // nobody looks: this room waits
      const { showing } = ring;
      if (!ring.asked && (!showing || (!still && showing.match && showing.seconds > showing.match.seconds + REST))) ask(i);
      if (!showing || (still && waiting)) return;
      const { frames, match } = showing;
      // Nobody can look further ahead than it has been calculated.
      showing.seconds = still ? Math.min(1, match?.seconds ?? 1) : match ? showing.seconds + dt : Math.min(showing.seconds + dt, (frames.length - 1) / 30);
      const f = Math.min(frames.length - 1, showing.seconds * 30);
      const at = Math.floor(f);
      stage!.show(ring.view, frames[at]!, frames[at + 1] ?? frames[at]!, f - at);
      const text = sentence(ring);
      if (ring.text.textContent !== text) ring.text.textContent = text;
    });
    if (still && !waiting) drawn++;
    document.body.dataset['frames'] = String(still ? drawn : Number(document.body.dataset['frames'] ?? 0) + 1);
  }
  requestAnimationFrame(draw);
}
main().catch((e: unknown) => (el('problem').textContent = `Could not start: ${String(e)}`));
