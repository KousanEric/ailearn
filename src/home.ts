// The first page. It begins with the visitor and not with the AIs: how do you practise? Then it shows who practises like that here.
import { EVENTS, EVENT_GROUPS, type EventId } from './sim/events.ts';
import { FINALS, extremes } from './train/compare.ts';
import type { LiveStatus } from './train/exported.ts';
import { answer } from './ui/findings.ts';
import { choice, getJson, showNav } from './ui/site.ts';
import { SLING, SlingChart } from './ui/slingChart.ts';
import { HABITS, type Habit, QUESTION, studentWords } from './ui/studentWords.ts';
import { Ten } from './ui/ten.ts';

const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });
const CODE = 'https://github.com/KousanEric/ailearn';

let words = choice.words;
let chosen: Habit = 'luck'; // the page begins with those who only hope: they fall off most beautifully
let status: LiveStatus | null = null;
let ten: Ten | null = null;
let slingChart: SlingChart | null = null;
const others = new Map<EventId, LiveStatus>();

function showChoice(): void {
  const s = studentWords(words.code);
  const box = el('habits');
  box.replaceChildren(make('legend', s.pick));
  for (const id of HABITS) {
    const label = make('label');
    const input = Object.assign(make('input'), { type: 'radio', name: 'habit', value: id, checked: id === chosen });
    input.onchange = () => {
      chosen = id;
      showResult();
      if (status) void ten?.show(id, status.ais);
    };
    const tick = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    tick.setAttribute('viewBox', '0 0 32 32');
    tick.setAttribute('aria-hidden', 'true');
    tick.innerHTML = '<rect x="4" y="6" width="22" height="22"/><path d="M8 17l8 8L33 1"/>';
    label.append(input, tick, make('span', s.habits[id]));
    box.append(label);
  }
}

/** What became of those who practise like the visitor, and the question that belongs to it. Every number comes from the results. */
function showResult(): void {
  const s = studentWords(words.code);
  const item = words.findings.items.find((i) => i.hypothesis === QUESTION[chosen])!;
  el('asked').textContent = item.question;
  const ais = status?.ais.filter((a) => a.strategy === chosen) ?? [];
  if (status && ais.length) {
    const learned = ais.filter((a) => a.learnedAt !== null).length;
    const over = ais.every((a) => a.finished);
    el('score').textContent = s.learned(learned, ais.length);
    el('score-more').textContent = over ? s.learnedMore(Math.round(ais[0]!.budgetHours)) : s.notYet;
    const way = words.ways[chosen];
    const { quickest, worst } = extremes(ais);
    const spread = [quickest === null ? '' : s.quickest(quickest.toFixed(1)), over && worst !== null ? s.worst(Math.round(ais[0]!.budgetHours), words.amount(worst, 'seconds')) : ''];
    el('spread').textContent = (chosen === 'luck' ? [s.spreadLuck, s.knownLuck] : [...spread, s.known(way.name, way.short, way.full)]).filter(Boolean).join(words.gap);
  }
  el('answers').replaceChildren(part(s.ais, status ? answer(item.hypothesis, FINALS.chair!, status.ais, words) : ''), part(s.people, item.people, item.sources), part(s.tryIt, item.tryIt));
}

/** A small heading, a few sentences and where they come from. */
function part(title: string, text: string, sources: readonly { text: string; link: string }[] = []): HTMLElement {
  const div = make('div');
  div.append(make('h3', title), make('p', text));
  for (const source of sources) div.lastElementChild!.append(' ', Object.assign(make('a', source.text), { href: source.link, target: '_blank', rel: 'noopener' }));
  return div;
}

/** What happened when five AIs got a help back that they no longer needed (D-122). */
function showSling(): void {
  const { sling, people, tryIt } = studentWords(words.code);
  const names = SLING.ais.map((ai) => ai.replace('-s', ' ').toUpperCase()).join(words.code === 'zh' ? '、' : ', ');
  const texts = { title: sling.title, text: sling.text(SLING.with, SLING.of, SLING.every), again: sling.again(SLING.without), fault: sling.fault, who: sling.who(names) };
  for (const [id, text] of Object.entries(texts)) el(`sling-${id}`).textContent = text;
  el('sling-people').replaceChildren(part(people, sling.people, [sling.source]));
  el('sling-try').replaceChildren(part(tryIt, sling.tryIt));
  slingChart ??= new SlingChart(el('sling-chart'), sling);
  slingChart.words = sling;
  slingChart.draw();
}

function showEvents(): void {
  const s = studentWords(words.code);
  const all = Object.values(EVENT_GROUPS).flat() as EventId[];
  el('events').replaceChildren(
    ...all.filter((event) => event in EVENTS).map((event) => {
      const a = Object.assign(make('a'), { href: `./rooms.html?event=${event}` });
      const { ais } = (event === 'chair' ? status : others.get(event)) ?? { ais: [] };
      const open = ais.filter((x) => !x.finished).length;
      const climbs = ais.some((x) => x.climb);
      const picture = Object.assign(make('img'), { src: `${import.meta.env.BASE_URL}stills/${event}.jpg`, alt: '', loading: 'lazy' as const });
      a.append(picture, make('h3', words.events[event].name), make('p', s.events[event]), make('small', [ais.length ? (open ? s.someDone(ais.length, open) : s.allDone(ais.length)) : '', climbs ? s.highest(Math.max(...ais.map((x) => x.climb?.passed.length ?? 0)), Object.keys(EVENTS[event].goal).length) : ''].filter(Boolean).join(words.code === 'zh' ? '。' : '. ')));
      return a;
    }),
  );
}

function speak(): void {
  const s = studentWords(words.code);
  document.documentElement.lang = words.code;
  document.title = words.title;
  showNav(el('bar'), 'home', words, (next) => {
    words = next;
    speak();
  });
  const texts = { title: s.title, lead: s.lead, replay: s.replay, pause: ten?.paused ? s.play : s.pause, 'not-you': s.notYou, 'class-title': s.classTitle, 'class-text': s.classText, 'class-go': s.classGo, 'events-title': s.eventsTitle, 'events-text': s.eventsText, 'real-title': s.realTitle, real: s.real, made: s.made, safety: words.safety };
  for (const [id, text] of Object.entries(texts)) el(id).textContent = text;
  el('more').replaceChildren(
    ...([['', s.more.code], ['/blob/main/docs/HOW-IT-WORKS.md', s.more.how], ['/blob/main/docs/EXPERIMENT.md', s.more.rules], ['/blob/main/docs/DECISIONS.md', s.more.mistakes]] as const).map(([path, text]) => Object.assign(make('a', text), { href: CODE + path })),
  );
  showChoice();
  showResult();
  showSling();
  showEvents();
}

el('pause').onclick = () => {
  if (!ten) return;
  ten.paused = !ten.paused;
  const s = studentWords(words.code);
  el('pause').textContent = ten.paused ? s.play : s.pause;
};

async function main(): Promise<void> {
  speak();
  status = await getJson<LiveStatus>('chair/status');
  showResult();
  showEvents();
  const count = status.ais.filter((a) => a.strategy === chosen).length;
  // On a phone ten next to each other would be too small to see, so they sit in two rows.
  ten = await Ten.open('chair', el('canvas') as HTMLCanvasElement, el('gym'), count, innerWidth > 640 ? count : Math.ceil(count / 2), (n) => words.amount(n, 'seconds'), innerWidth > 640 ? 1.15 : undefined);
  await ten.show(chosen, status.ais);
  // The other events can wait: they are further down.
  for (const event of await getJson<EventId[]>('index')) {
    if (event === 'chair') continue;
    others.set(event, await getJson<LiveStatus>(`${event}/status`));
    showEvents();
  }
}
main().catch((e: unknown) => (el('spread').textContent = `Could not start: ${String(e)}`));
