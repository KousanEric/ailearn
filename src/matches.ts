// The matches of the hopping duel or (?event=roll) of log rolling: any stored brain against any other one, simulated here and now.
import { MATCH_TIME, placeFor } from './sim/attempt.ts';
import { type Fight, battleOf } from './sim/battles.ts';
import { Figure } from './stage/figure.ts';
import { MainStage } from './stage/mainStage.ts';
import type { AlgorithmId } from './train/algorithms/index.ts';
import { worldHash } from './train/config.ts';
import { type DuelAi, type DuelStatus, circles, shareAgainst, strengthOf } from './train/duelHistory.ts';
import { testOpponents } from './train/strength.ts';
import { type Point, StrengthCurve } from './ui/strengthCurve.ts';
import { EN, ZH, type Words } from './ui/words.ts';
import type { Answer, Ask, Brain } from './workers/match.worker.ts';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
/** Next to a running trainer: its own numbers, right now. On the published website: the files it left behind. */
const LIVE = import.meta.env.DEV;
const event = battleOf(location.search);
const getJson = async <T>(live: string, stored: string): Promise<T> => {
  const r = await fetch(LIVE ? `/live-data/${event}/${live}` : `${import.meta.env.BASE_URL}matches/${event}/${stored}.json`);
  if (!r.ok) throw new Error(`${stored}: ${r.status}`);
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

/** One brain: whose it is and how old. */
interface Fighter {
  ai: string;
  generation: number;
}
interface Wish {
  ask: number;
  blue: Fighter;
  white: Fighter;
  /** The place in which the one with the blue cloth begins. */
  place: 0 | 1;
  seed: number;
}
interface Showing extends Wish {
  /** What has been calculated so far. The simulation is always a little ahead of the picture. */
  frames: Float32Array[];
  /** null as long as it is not over: nobody knows how it will end. */
  match: Fight | null;
}
let ais: DuelAi[] = [];
let secondsSinceUpdate = 0;
let blue: Fighter | null = null;
let white: Fighter | null = null;
/** Show the newest brain as soon as there is one, until the visitor chooses something else. */
let follow = true;
let showing: Showing | null = null;
let problem = '';
let seed = 0;
let asked = 0;
let waiting: Wish | null = null;

const strip = document.querySelector('footer')!;
const stage = new MainStage(() => strip.offsetHeight);
stage.event = event;
// On a phone there is no free corner for the lines about the practice. They stand in the strip, and the picture ends above it.
const phone = matchMedia('(max-width: 760px)');
const arrange = (): void => (phone.matches ? strip.prepend(el('status')) : strip.before(el('status')));
phone.onchange = arrange;
arrange();
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--strip', phone.matches ? `${strip.offsetHeight}px` : '');
  dispatchEvent(new Event('resize'));
}).observe(strip);
let figure: Figure | null = null;
const curve = new StrengthCurve(el('curve'), (generation) => blue && choose({ ...blue, generation }, white));
const worker = new Worker(new URL('./workers/match.worker.ts', import.meta.url), { type: 'module', name: event });
const fail = (e: unknown): void => {
  problem = String(e);
  update();
};
worker.onerror = (e) => fail(e.message || 'the physics engine did not start');
worker.onmessage = async ({ data }: MessageEvent<Answer>) => {
  if (data.type === 'error') return fail(data.message);
  if (data.type === 'world') {
    figure = new Figure(event, data.info, await stage.bones);
    figure.pose(data.standing, data.standing, 0);
    stage.scene.add(figure.root);
    dress();
  } else {
    if (waiting?.ask === data.ask) {
      showing = { ...waiting, frames: [], match: null };
      waiting = null;
      time = 0;
      dress();
    }
    if (showing?.ask !== data.ask) return; // nobody wants to see it any more
    const begins = showing.frames.length === 0;
    showing.frames.push(...data.frames);
    showing.match = data.result;
    if (!begins && !data.result) return; // only more pictures: nothing to write
  }
  update();
};
/** The numbers and the colour of the cloth. */
function dress(): void {
  if (!showing || !figure) return;
  const numbers = [showing.blue, showing.white].map((f) => String(f.generation)) as [string, string];
  if (showing.place === 1) numbers.reverse();
  figure.versus(numbers, showing.place);
}

const brains = new Map<string, Promise<Brain>>();
function brain({ ai, generation }: Fighter): Promise<Brain> {
  const name = `${ai}/${generation}`;
  const known = brains.get(name) ?? getJson<Brain>(`fighter/${name}`, name);
  brains.set(name, known);
  known.catch(() => brains.delete(name));
  return known;
}
/** Against its own past, everybody fights with the limit it practised with: that gives its recorded matches again. */
const limitFor = (a: Fighter, b: Fighter): number => (a.ai === b.ai && aiOf(a)?.matchTime) || MATCH_TIME;
/** The next match of the two who are chosen. The same start is played from both sides, one after the other. */
async function play(wanted?: number): Promise<void> {
  if (!blue || !white) return;
  const start = wanted ?? ++seed;
  const mine: Wish = (waiting = { ask: ++asked, blue, white, place: placeFor(start), seed: start });
  try {
    const both = (await Promise.all([brain(blue), brain(white)])) as [Brain, Brain];
    if (waiting !== mine) return;
    worker.postMessage({ ring: 0, ask: mine.ask, brains: mine.place === 0 ? both : [both[1], both[0]], seed: start, limit: limitFor(mine.blue, mine.white) } satisfies Ask);
  } catch (e) {
    if (waiting === mine) waiting = null;
    fail(e);
  }
}
function choose(a: Fighter | null, b: Fighter | null, wanted?: number, following = false): void {
  [blue, white, follow] = [a, b, following];
  problem = '';
  void play(wanted);
  update();
}
const aiOf = (f: Fighter | null | undefined): DuelAi | undefined => ais.find((a) => a.name === f?.ai);
const newestOf = (a: DuelAi): number => a.tests.at(-1)?.generation ?? 0;
function showNewest(): void {
  const ai = aiOf(blue) ?? ais.find((a) => a.tests.length > 0);
  if (ai) choose({ ai: ai.name, generation: newestOf(ai) }, { ai: ai.name, generation: 0 }, undefined, true);
}

const wayName = (id: AlgorithmId): string => words.ways[id].short;
const aiName = (a: DuelAi): string => `${wayName(a.strategy)} ${a.number}`;
const fighterName = (f: Fighter): string => {
  const a = aiOf(f);
  return a && f.generation > 0 ? words.duels.fighter(aiName(a), f.generation) : words.duels.beginner;
};
const points = new Map<string, { tests: number; list: Point[] }>();
function pointsOf(a: DuelAi): Point[] {
  const known = points.get(a.name);
  if (known?.tests === a.tests.length) return known.list;
  const strength = a.tests.length ? strengthOf(a) : new Map();
  const list = a.tests.map((t) => ({ generation: t.generation, winRate: t.winRate, ...strength.get(t.generation)! }));
  points.set(a.name, { tests: a.tests.length, list });
  return list;
}

function options(select: HTMLSelectElement, list: readonly (readonly [string, string])[], value: string): void {
  const key = JSON.stringify(list);
  if (select.dataset['list'] !== key) select.replaceChildren(...list.map(([v, text]) => new Option(text, v)));
  select.dataset['list'] = key;
  select.value = value;
}
const sides = [
  { ai: el<HTMLSelectElement>('blue-ai'), generation: el<HTMLSelectElement>('blue-generation'), get: () => blue, set: (f: Fighter) => choose(f, white) },
  { ai: el<HTMLSelectElement>('white-ai'), generation: el<HTMLSelectElement>('white-generation'), get: () => white, set: (f: Fighter) => choose(blue, f) },
];
for (const s of sides) {
  s.ai.onchange = () => {
    const a = ais.find((x) => x.name === s.ai.value);
    if (a) s.set({ ai: a.name, generation: newestOf(a) });
  };
  s.generation.onchange = () => s.set({ ai: s.ai.value, generation: Number(s.generation.value) });
}

/** Writes every number on the page. The big ones belong to the brain in the blue cloth, never to the trainer. */
function update(): void {
  const w = words.duels;
  (el('rooms-link') as HTMLAnchorElement).href = `./rooms.html?event=${event}`;
  document.documentElement.lang = words.code;
  document.title = `${words.title} · ${w.title[event]}`;
  curve.words = w;
  for (const [id, text] of Object.entries({ event: `${words.title} · ${w.title[event]}`, newest: w.newest, next: w.next, 'open-table': el('panel').hidden ? w.table : words.close, language: words.other, safety: words.safety, 'rooms-link': w.basics, more: w.explainMore, 'table-hint': w.tableHint }))
    el(id).textContent = text;
  const f = showing?.blue ?? null;
  const ai = aiOf(f ?? blue);
  const point = ai && f ? pointsOf(ai).find((p) => p.generation === f.generation) : undefined;
  el('generation').textContent = f ? words.generation(f.generation) : problem || ais.length === 0 ? '' : words.loading;
  el('rate').textContent = point ? w.wins(Math.round(100 * point.winRate)) : '';
  el('result').textContent = point ? w.strength(Math.round(point.points), Math.round(point.giveOrTake)) : f?.generation === 0 ? w.strength(1000, 0) : '';
  el('explain').textContent = problem || (ais.length === 0 ? w.nobody : showing && showing.blue.ai === showing.white.ai ? w.explain : '');
  el('versus').textContent = showing ? w.versus(fighterName(showing.blue), fighterName(showing.white)) : '';
  el('state').textContent = !ai ? '' : ai.finished ? w.over : LIVE && secondsSinceUpdate < 900 ? w.live : w.stopped;
  el('totals').textContent = ai ? w.practice(ai.practised, ai.hours) : '';
  el('firsts').replaceChildren(
    ...(!ai ? [] : ai.firsts.length === 0 ? [w.noFirsts] : ai.firsts.map((x) => {
      const line = document.createElement('div');
      const watch = Object.assign(document.createElement('button'), { textContent: w.watch });
      watch.onclick = () => choose({ ai: ai.name, generation: x.generation }, { ai: ai.name, generation: x.opponent }, x.seed);
      line.append(w.firsts[x.kind](x.generation), watch);
      return line;
    })),
  );
  for (const s of sides) {
    const at = s.get();
    options(s.ai, ais.map((a) => [a.name, aiName(a)]), at?.ai ?? '');
    options(s.generation, [0, ...(aiOf(at)?.tests.map((t) => t.generation) ?? [])].map((g) => [String(g), words.generation(g)]), String(at?.generation ?? 0));
  }
  curve.update(ai ? pointsOf(ai) : [], f?.generation ?? null);
  if (!el('panel').hidden && ai) drawTable(ai);
  Object.assign(document.body.dataset, { generation: f?.generation ?? '', seed: showing?.seed ?? '', winner: showing?.match ? String(showing.match.winner) : '', ready: figure !== null });
}
function drawTable(ai: DuelAi): void {
  const w = words.duels;
  const all = [0, ...ai.tests.map((t) => t.generation)];
  const some = testOpponents(all.length).map((i) => all[i]!);
  const cell = (tag: 'th' | 'td', text: string): HTMLTableCellElement => Object.assign(document.createElement(tag), { textContent: text });
  const row = (cells: HTMLElement[]): HTMLElement => {
    const tr = document.createElement('tr');
    tr.append(...cells);
    return tr;
  };
  el('table').replaceChildren(
    row([cell('th', ''), ...some.map((g) => cell('th', String(g)))]),
    ...some.map((a) =>
      row([
        cell('th', String(a)),
        ...some.map((b) => {
          const met = shareAgainst(ai, a, b);
          const td = cell('td', met ? `${Math.round(100 * met.share)}%` : '');
          if (met) {
            td.style.background = `rgba(31, 78, 121, ${(met.share * 0.85).toFixed(2)})`;
            if (met.share > 0.5) td.style.color = '#f6f6f1';
          }
          return td;
        }),
      ]),
    ),
  );
  const [round] = circles(ai);
  el('circles').textContent = round ? w.circle(...round) : w.noCircle;
  const wins = ai.tests.at(-1)?.wins;
  el('howwon').textContent = wins ? w.howWon[ai.event](wins) : '';
}

/** Seconds since the match on screen began, in the time of the page. */
let time = 0;
let last = 0;
/** First the match, then its last two seconds again at half speed. */
const [REST, REPLAY] = [1, 2];
function sentence({ match: m, blue: a, white: b, place }: Showing, at: number): string {
  const w = words.duels;
  if (!m || at < m.seconds) return w.now(at);
  if (m.void) return w.void;
  if (m.winner === null) return w.draw(m.seconds, m.losses.some((l) => l !== null));
  const why = m.losses[1 - m.winner]!;
  return w.won(fighterName(m.winner === place ? a : b), m.seconds, words.why[why] ?? why, w.how[m.how ?? 'alone']);
}
function draw(now: number): void {
  requestAnimationFrame(draw);
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (showing && figure) {
    const { frames, match } = showing;
    // Nobody can look further ahead than it has been calculated.
    time = match ? time + dt : Math.min(time + dt, (frames.length - 1) / 30);
    const seconds = match?.seconds ?? Infinity;
    const back = Math.min(REPLAY, seconds);
    const again = time - seconds - REST;
    const replaying = again > 0;
    const at = replaying ? Math.min(seconds, seconds - back + again / 2) : Math.min(seconds, time);
    const f = Math.min(frames.length - 1, at * 30);
    const i = Math.floor(f);
    figure.pose(frames[i]!, frames[i + 1] ?? frames[i]!, f - i);
    stage.watch(figure.places, dt);
    // On the log everybody wants to know how fast it turns, and which way.
    const text = sentence(showing, time) + (event === 'roll' && !replaying && time < seconds ? (words.code === 'zh' ? `。${words.log(figure.logSpeed)}。` : `. ${words.log(figure.logSpeed)}.`) : '');
    if (el('now').textContent !== text) el('now').textContent = text;
    const slow = replaying ? words.duels.replay : '';
    if (el('slow').textContent !== slow) el('slow').textContent = slow;
    if (again > 2 * back + 1.5 && !waiting) void play();
  }
  stage.render();
}

el('next').onclick = () => void play();
el('newest').onclick = showNewest;
el('language').onclick = () => {
  words = words.code === 'en' ? ZH : EN;
  choice({ lang: words.code });
  update();
};
el('open-table').onclick = () => {
  const box = el('panel');
  box.hidden = !box.hidden;
  el('open-table').setAttribute('aria-expanded', String(!box.hidden));
  document.body.classList.toggle('table-open', !box.hidden);
  stage.sidePanel = box.offsetWidth;
  update();
};

async function look(): Promise<void> {
  try {
    const found = await getJson<DuelStatus>('matches', 'index');
    const world = worldHash(event, 4);
    ({ secondsSinceUpdate } = found);
    ais = found.ais.filter((a) => a.world === world); // brains from other physics or rules cannot fight here
    const ai = aiOf(blue);
    if (!blue || (follow && ai && newestOf(ai) !== blue.generation)) showNewest();
    update();
  } catch (e) {
    if (!ais.length) fail(e);
  }
  if (LIVE) setTimeout(look, 5000);
}
update();
requestAnimationFrame(draw);
void look();
