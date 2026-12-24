// Which way of practising is ahead? One line for every room, and the control group at the end.
// The order follows the rule of docs/EXPERIMENT.md: how many have learned it, then how soon, then how well the last test went.
import type { AlgorithmId } from '../train/algorithms/index.ts';
import { summarise } from '../train/compare.ts';
import type { LiveAi } from '../train/exported.ts';
import type { Words } from './words.ts';

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

export function order(rooms: readonly AlgorithmId[], ais: readonly LiveAi[]): AlgorithmId[] {
  const of = new Map(rooms.map((id) => [id, summarise(id, ais.filter((a) => a.strategy === id))]));
  const hours = (id: AlgorithmId): number => Math.min(of.get(id)!.hours, 1e9); // Infinity minus Infinity is no number
  return [...rooms].sort((a, b) => Number(a === 'luck') - Number(b === 'luck') || of.get(b)!.learned - of.get(a)!.learned || hours(a) - hours(b) || of.get(b)!.hold - of.get(a)!.hold);
}

export function showStandings(box: HTMLElement, rooms: readonly AlgorithmId[], ais: readonly LiveAi[], w: Words): void {
  const s = w.standings;
  const over = ais.length > 0 && ais.every((a) => a.finished);
  const table = make('table');
  const head = make('tr');
  head.append(make('th', s.way), make('th', s.learned), make('th', s.hours));
  table.append(head);
  for (const id of order(rooms, ais)) {
    const mine = ais.filter((a) => a.strategy === id);
    const { hours, learned } = summarise(id, mine);
    const row = make('tr', '', id === 'luck' ? 'control' : '');
    const name = make('td');
    name.append(make('b', w.ways[id].name), ` ${w.ways[id].short}`);
    const dots = make('td', '', 'dots');
    dots.title = w.rooms.learned(learned, mine.length);
    // Those who have learned it first, then those who still practise, then those who ran out of time.
    const kind = (a: LiveAi): string => (a.learnedAt !== null ? 'yes' : a.finished ? 'no' : 'open');
    for (const k of ['yes', 'open', 'no']) for (const a of mine) if (kind(a) === k) dots.append(make('i', '', k));
    dots.append(make('span', `${learned}/${mine.length}`));
    row.append(name, dots, make('td', hours < Infinity ? s.after(hours) : s.none));
    table.append(row);
  }
  const legend = make('p', '', 'legend');
  for (const [k, text] of [['yes', s.yes], ['open', s.open], ['no', s.no]] as const) {
    const item = make('span');
    item.append(make('i', '', k), text);
    legend.append(item);
  }
  box.replaceChildren(make('h2', over ? s.final : s.title), make('p', over ? s.rule : `${s.early} ${s.rule}`), table, legend);
}
