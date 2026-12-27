// For a whole class in front of one screen: everybody bets on a way of practising, and then the class sees what really happened.
// The votes never leave this computer. The results are worked out here, by the rules of docs/EXPERIMENT.md.
import { compareRooms, summarise } from './train/compare.ts';
import type { LiveStatus } from './train/exported.ts';
import { choice, getJson, showNav } from './ui/site.ts';
import { order } from './ui/standings.ts';
import { HABITS, type Habit, studentWords } from './ui/studentWords.ts';
import { Ten } from './ui/ten.ts';

const el = (id: string): HTMLElement => document.getElementById(id) as HTMLElement;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

/** Nobody votes for pure luck: it is there to compare with, and comes last. */
const WAYS = HABITS.filter((id) => id !== 'luck');
let words = choice.words;
const votes = Object.fromEntries(WAYS.map((id) => [id, 0])) as Record<Habit, number>;
let shown = false;
let watching: Habit = 'ppo';
let status: LiveStatus | null = null;
let ten: Promise<Ten> | null = null;

// A page that is loaded again by accident must not cost a class its votes.
try {
  const kept = JSON.parse(sessionStorage.getItem('votes') ?? '{}') as Record<string, unknown>;
  for (const id of WAYS) if (Number.isInteger(kept[id]) && (kept[id] as number) >= 0) votes[id] = kept[id] as number;
} catch {
  /* it works without it */
}
const keep = (): void => {
  try {
    sessionStorage.setItem('votes', JSON.stringify(votes));
  } catch {
    /* it works without it */
  }
};
const all = (): number => WAYS.reduce((n, id) => n + votes[id], 0);
/** a, b and c, in the language of the page. */
const list = (names: string[]): string => new Intl.ListFormat(words.code, { type: 'conjunction' }).format(names);

function showBallot(): void {
  const s = studentWords(words.code);
  el('ballot').replaceChildren(
    ...WAYS.map((id) => {
      const row = make('div', '', 'option');
      const count = make('b', String(votes[id]));
      const less = make('button', '−');
      const more = make('button', '+', 'more');
      less.setAttribute('aria-label', s.class.less(s.habits[id]));
      more.setAttribute('aria-label', s.class.more(s.habits[id]));
      const add = (n: number) => (): void => {
        votes[id] = Math.max(0, votes[id] + n);
        count.textContent = String(votes[id]);
        less.disabled = votes[id] === 0;
        keep();
        ready();
        if (shown) showResult();
      };
      less.disabled = votes[id] === 0;
      [less.onclick, more.onclick] = [add(-1), add(1)];
      row.append(make('p', s.habits[id]), less, count, more);
      return row;
    }),
  );
}
function ready(): void {
  (el('show') as HTMLButtonElement).disabled = !status || all() === 0;
  el('hint').textContent = all() === 0 ? studentWords(words.code).class.first : '';
}

function showResult(): void {
  if (!status) return;
  const s = studentWords(words.code);
  const c = s.class;
  const { ais } = status;
  const quote = (id: Habit): string => (words.code === 'zh' ? `“${s.habits[id].replace(/。$/, '')}”` : `“${s.habits[id].replace(/\.$/, '')}”`);
  const most = Math.max(...WAYS.map((id) => votes[id]));
  const bets = most ? WAYS.filter((id) => votes[id] === most) : [];
  el('yours').textContent = bets.length === 1 ? c.yours(s.habits[bets[0]!].replace(/[.。]$/, ''), c.votes(most)) : bets.length ? c.tie(list(bets.map(quote))) : '';
  const of = (id: Habit) => ais.filter((a) => a.strategy === id);
  const learned = (id: Habit): number => of(id).filter((a) => a.learnedAt !== null).length;
  const sorted = order([...WAYS], ais) as Habit[];
  el('bars').replaceChildren(
    ...sorted.map((id) => {
      const row = make('div', '', `way${bets.some((b) => b === id) ? ' bet' : ''}`);
      const boxes = make('div', '', 'ten');
      const [n, count] = [learned(id), of(id).length];
      for (let i = 0; i < count; i++) boxes.append(make('i', '', i < n ? 'yes' : ''));
      const line = make('p');
      line.append(make('b', s.habits[id]), `${words.gap}${c.result(n, count)}`);
      const known = make('small', c.about(words.ways[id].name, words.ways[id].short, words.ways[id].full, votes[id]));
      row.append(line, boxes, known);
      return row;
    }),
  );
  // Who is in front, and is that more than chance? The same rule as in the experiment, for every pair with the first one.
  const first = sorted.filter((id) => learned(id) === learned(sorted[0]!));
  const near = sorted.filter((id) => !first.includes(id) && first.some((f) => compareRooms(summarise(f, of(f)), summarise(id, of(id))).hours !== 'first'));
  const lead = first.length > 1 ? c.frontTie(list(first.map(quote))) : c.front(quote(first[0]!));
  el('front').textContent = [lead, ais.every((a) => a.finished) ? (near.length === sorted.length - first.length ? c.unclearAll : near.length ? c.unclear(list(near.map(quote))) : c.clear) : c.open].join(words.gap);
  el('luck').textContent = c.luck(learned('luck'), of('luck').length);
  el('watch').replaceChildren(
    ...[...sorted, 'luck' as const].map((id) => {
      const b = make('button', s.habits[id]);
      b.setAttribute('aria-pressed', String(id === watching));
      b.onclick = () => {
        watching = id;
        for (const x of el('watch').children) x.setAttribute('aria-pressed', String(x === b));
        void look();
      };
      return b;
    }),
  );
}
/** The gym is only opened when somebody wants to see it. */
async function look(): Promise<void> {
  if (!status) return;
  const { ais } = status;
  const count = ais.filter((a) => a.strategy === watching).length;
  ten ??= Ten.open('chair', el('canvas') as HTMLCanvasElement, el('gym'), count, innerWidth > 640 ? count : Math.ceil(count / 2), (n) => words.amount(n, 'seconds'));
  await (await ten).show(watching, ais);
}
function reveal(now: boolean): void {
  shown = now;
  for (const id of ['result', 'look', 'talk']) el(id).hidden = !now;
  if (now) showResult();
}

/** A sheet of paper for everybody. It is only there when the page is printed. */
function showSheet(): void {
  const s = studentWords(words.code);
  const { sheet } = s.class;
  const ways = make('ul', '', 'ways');
  for (const id of WAYS) ways.append(make('li', s.habits[id]));
  const lines = (title: string, n: number): HTMLElement[] => [make('h2', title), ...Array.from({ length: n }, () => make('div', '', 'line'))];
  el('sheet').replaceChildren(make('h1', sheet.title), make('p', `${sheet.name}: ______________________________`), ways, ...lines(sheet.guess, 2), ...lines(sheet.see, 2), ...lines(sheet.result, 2), ...lines(sheet.week, 2), ...lines(sheet.check, 2));
}

function speak(): void {
  const s = studentWords(words.code);
  const c = s.class;
  document.documentElement.lang = words.code;
  document.title = `${words.title} · ${s.nav.class}`;
  showNav(el('bar'), 'class', words, (next) => {
    words = next;
    speak();
  });
  const hours = Math.round(status?.ais[0]?.budgetHours ?? 36);
  const texts = { title: c.title, lead: c.lead, task: c.task(hours), show: c.show, done: c.done, 'look-title': c.watch, replay: s.replay, 'talk-title': c.talkTitle, print: c.print, again: c.again, 'not-you': s.notYou, safety: words.safety };
  for (const [id, text] of Object.entries(texts)) el(id).textContent = text;
  el('questions').replaceChildren(...c.talk.map((q) => make('li', q)));
  showBallot();
  ready();
  showSheet();
  if (shown) showResult();
}

el('show').onclick = () => {
  reveal(true);
  el('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  void look();
};
el('again').onclick = () => {
  for (const id of WAYS) votes[id] = 0;
  keep();
  reveal(false);
  speak();
  scrollTo(0, 0);
};
el('print').onclick = () => print();

speak();
getJson<LiveStatus>('chair/status').then(
  (s) => {
    status = s;
    speak();
  },
  (e: unknown) => (el('hint').textContent = `Could not start: ${String(e)}`),
);
