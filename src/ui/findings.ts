// "What can people learn from this?" The answers of the AIs are worked out here from the results,
// by the rules written down in docs/EXPERIMENT.md and docs/EXPERIMENT-EVENTS.md before the finals were over. No answer is written by hand.
import type { AlgorithmId } from '../train/algorithms/index.ts';
import { type Final, compareClimbs, compareRooms, needed, planned, summarise } from '../train/compare.ts';
import type { LiveAi } from '../train/exported.ts';
import type { Finding, Words } from './words.ts';

const asked = (final: Final, hypothesis: Finding['hypothesis']): ReturnType<typeof planned> => planned(final.rooms).filter((q) => q.hypothesis === hypothesis);

export function answer(hypothesis: Finding['hypothesis'], final: Final, ais: readonly LiveAi[], w: Words): string {
  const f = w.findings;
  const questions = asked(final, hypothesis);
  const rooms = [...new Set(questions.flatMap((q) => [q.first, q.second]))];
  const of = (id: AlgorithmId): LiveAi[] => ais.filter((a) => a.strategy === id);
  // Looking earlier and stopping when the result is nice would make chance findings more likely. So nobody gets to see one before the end.
  const done = rooms.map((id) => of(id).filter((a) => a.finished).length);
  if (done.some((n) => n < final.perRoom)) return f.open(done.reduce((s, n) => s + n, 0), rooms.length * final.perRoom);
  const { first, second } = questions[0]!;
  const [a, b] = [w.ways[first].name, w.ways[second].name];
  if (ais.some((x) => x.climb)) {
    // Several levels: whoever got further is better, and just as far in fewer hours counts too.
    const results = questions.map((q) => compareClimbs(of(q.first), of(q.second)));
    if (hypothesis === 'H1') return f.luck(results.filter((r) => r.verdict === 'first').length, results.length);
    const { won, pairs, verdict } = results[0]!;
    return verdict === 'first' ? f.further(a, b, won, pairs) : verdict === 'second' ? f.other(a, b, pairs - won, pairs) : f.none(a, b);
  }
  const results = questions.map((q) => compareRooms(summarise(q.first, of(q.first)), summarise(q.second, of(q.second))));
  if (hypothesis === 'H1') return f.luck(results.filter((r) => r.hours === 'first' || (r.hours !== 'second' && r.hold === 'first')).length, results.length);
  const r = results[0]!;
  if (r.hours === 'first') return f.sooner(a, b, r.byHours, r.pairs);
  if (r.hours === 'second') return f.other(a, b, r.pairs - r.byHours, r.pairs);
  if (r.hold === 'first') return f.longer(a, b, r.byHold, r.pairs);
  if (r.hold === 'second') return f.other(a, b, r.pairs - r.byHold, r.pairs);
  return f.none(a, b);
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

export function showFindings(box: HTMLElement, final: Final, ais: readonly LiveAi[], w: Words): void {
  const f = w.findings;
  const list = f.items.filter((item) => asked(final, item.hypothesis).length > 0).map((item) => {
    const part = (label: string, text: string): HTMLElement => {
      const p = make('p');
      p.append(make('b', `${label} `), text);
      return p;
    };
    const people = part(f.people, item.people);
    for (const s of item.sources) people.append(' ', Object.assign(make('a', s.text), { href: s.link, target: '_blank', rel: 'noopener' }));
    const article = make('article');
    article.append(make('h3', item.question), part(f.ais, answer(item.hypothesis, final, ais, w)), people, part(f.tryIt, item.tryIt));
    return article;
  });
  const grid = make('div', '', 'findings');
  grid.append(...list);
  box.replaceChildren(make('h2', f.title), make('p', f.intro, 'lead'), grid, make('p', f.rule(needed(final.perRoom, final.perRoom), final.perRoom ** 2), 'rule'));
}
