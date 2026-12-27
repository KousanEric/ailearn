// Which way of practising is ahead? One line for every room, and the control group at the end.
// The order follows the rule of docs/EXPERIMENT.md: how many have learned it, then how soon, then how well the last test went.
import type { AlgorithmId } from '../train/algorithms/index.ts';
import { byHeight, higher, summarise, tournament } from '../train/compare.ts';
import type { LiveAi } from '../train/exported.ts';
import type { Words } from './words.ts';

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), { textContent: text, className });

export function order(rooms: readonly AlgorithmId[], ais: readonly LiveAi[]): AlgorithmId[] {
  const of = new Map(rooms.map((id) => [id, summarise(id, ais.filter((a) => a.strategy === id))]));
  const hours = (id: AlgorithmId): number => Math.min(of.get(id)!.hours, 1e9); // Infinity minus Infinity is no number
  return [...rooms].sort((a, b) => Number(a === 'luck') - Number(b === 'luck') || of.get(b)!.learned - of.get(a)!.learned || hours(a) - hours(b) || of.get(b)!.hold - of.get(a)!.hold);
}

/** The same for events with several levels: points from every AI against every AI of the other rooms, then whose best AI is better. */
export function orderByHeight(rooms: readonly AlgorithmId[], ais: readonly LiveAi[]): AlgorithmId[] {
  const learning = rooms.filter((id) => id !== 'luck');
  const points = tournament(learning, ais);
  const best = (id: AlgorithmId): LiveAi => byHeight(ais.filter((a) => a.strategy === id))[0]!;
  learning.sort((a, b) => points.get(b)! - points.get(a)! || Number(higher(best(b), best(a))) - Number(higher(best(a), best(b))));
  return [...learning, ...rooms.filter((id) => id === 'luck')];
}

/** Events with several levels: how many levels every single AI has learned. */
function showHeights(box: HTMLElement, rooms: readonly AlgorithmId[], ais: readonly LiveAi[], w: Words, careful?: string): void {
  const s = w.heights;
  const over = ais.length > 0 && ais.every((a) => a.finished);
  const table = make('table');
  const head = make('tr');
  head.append(make('th', w.standings.way), make('th', s.each), make('th', s.typical));
  table.append(head);
  for (const id of orderByHeight(rooms, ais)) {
    const mine = byHeight(ais.filter((a) => a.strategy === id));
    const row = make('tr', '', id === 'luck' ? 'control' : '');
    const name = make('td');
    name.append(make('b', w.ways[id].name), ` ${w.ways[id].short}`);
    const levels = make('td', '', 'levels');
    for (const a of mine) levels.append(make('span', `${a.climb?.passed.length ?? 0}${a.finished ? '' : '…'}`));
    const passed = mine[Math.floor(mine.length / 2)]?.climb?.passed ?? []; // the one in the middle; of two, the worse one
    row.append(name, levels, make('td', passed.length ? s.reached(passed.length, passed.at(-1)!) : s.none));
    table.append(row);
  }
  box.replaceChildren(make('h2', over ? w.standings.final : w.standings.title), make('p', over ? s.rule : `${w.standings.early}${w.gap}${s.rule}`), table, ...(over ? [] : [make('p', s.open, 'legend')]), ...(careful ? [make('p', careful, 'careful')] : []));
}

/** `careful`: what one has to know before drawing conclusions from the table. */
export function showStandings(box: HTMLElement, rooms: readonly AlgorithmId[], ais: readonly LiveAi[], w: Words, careful?: string): void {
  if (ais.some((a) => a.climb)) return showHeights(box, rooms, ais, w, careful);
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
  box.replaceChildren(make('h2', over ? s.final : s.title), make('p', over ? s.rule : `${s.early}${w.gap}${s.rule}`), table, legend);
}
