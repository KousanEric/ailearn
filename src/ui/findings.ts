// "What can people learn from this?" The answers of the AIs are worked out here from the results,
// by the rules written down in docs/EXPERIMENT.md before the experiment began. No answer is written by hand.
import type { AlgorithmId } from '../train/algorithms/index.ts';
import { PLANNED, compareRooms, summarise } from '../train/compare.ts';
import type { LiveAi } from '../train/exported.ts';
import type { Finding, Words } from './words.ts';

/** AIs that every room needs before anything is called a result. */
const PER_ROOM = 5;

export function answer(hypothesis: Finding['hypothesis'], ais: readonly LiveAi[], w: Words): string {
  const f = w.findings;
  const planned = PLANNED.filter((p) => p.hypothesis === hypothesis);
  const rooms = [...new Set(planned.flatMap((p) => [p.first, p.second]))];
  const of = (id: AlgorithmId): LiveAi[] => ais.filter((a) => a.strategy === id);
  const done = rooms.reduce((n, id) => n + of(id).filter((a) => a.finished).length, 0);
  const needed = rooms.length * PER_ROOM;
  if (done < needed || rooms.some((id) => of(id).length < PER_ROOM)) return f.open(done, needed);
  const results = planned.map(({ first, second }) => ({ first, second, ...compareRooms(summarise(first, of(first)), summarise(second, of(second))) }));
  if (hypothesis === 'H1') return f.luck(results.filter((r) => r.hours === 'first' || (r.hours !== 'second' && r.hold === 'first')).length, results.length);
  const r = results[0]!;
  const [a, b] = [w.ways[r.first].name, w.ways[r.second].name];
  if (r.hours === 'first') return f.sooner(a, b, r.byHours, r.pairs);
  if (r.hours === 'second') return f.other(a, b, r.pairs - r.byHours, r.pairs);
  if (r.hold === 'first') return f.longer(a, b, r.byHold, r.pairs);
  if (r.hold === 'second') return f.other(a, b, r.pairs - r.byHold, r.pairs);
  return f.none(a, b);
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

export function showFindings(box: HTMLElement, ais: readonly LiveAi[], w: Words): void {
  const f = w.findings;
  const list = f.items.map((item) => {
    const part = (label: string, text: string): HTMLElement => {
      const p = make('p');
      p.append(make('b', `${label} `), text);
      return p;
    };
    const people = part(f.people, item.people);
    for (const s of item.sources) people.append(' ', Object.assign(make('a', s.text), { href: s.link, target: '_blank', rel: 'noopener' }));
    const article = make('article');
    article.append(make('h3', item.question), part(f.ais, answer(item.hypothesis, ais, w)), people, part(f.tryIt, item.tryIt));
    return article;
  });
  const grid = make('div', '', 'findings');
  grid.append(...list);
  box.replaceChildren(make('h2', f.title), make('p', f.intro, 'lead'), grid, make('p', f.rule, 'rule'));
}
