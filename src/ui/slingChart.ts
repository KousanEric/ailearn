// The picture for "What if the training wheels go back on?" on the first page: five AIs, once with the sling and once
// without it (D-122). The lines join the real tests. Every number, also the ones in the text, comes from the results.
import found from '../../findings/step-up-1.json' with { type: 'json' };
import type { StudentWords } from './studentWords.ts';

type Way = 'sling-empty' | 'free-empty';
/** The AIs that this is about: everybody who keeps a notebook and had learned to hop. PPO forgot less, see D-122. */
const FIVE = Object.entries(found.passed as Record<string, Record<Way, number[]>>).filter(([ai]) => /^(sac|td3)-/.test(ai));
const together = (way: Way): number[] => FIVE[0]![1][way].map((_, i) => FIVE.reduce((n, [, ways]) => n + ways[way][i]!, 0));

/** Tries that worked, of `of`, in the test on arrival and then after every `every` minutes of practice. */
export const SLING = { with: together('sling-empty'), without: together('free-empty'), of: FIVE.length * found.tries, every: found.every, ais: FIVE.map(([ai]) => ai) };

const NS = 'http://www.w3.org/2000/svg';
const [INK, GREY, GREEN, ORANGE, WHITE] = ['#1b2320', '#55605b', '#1f3f33', '#e2571e', '#fff'];

export class SlingChart {
  private readonly svg = document.createElementNS(NS, 'svg');
  private readonly tip = Object.assign(document.createElement('div'), { className: 'tip', hidden: true });
  private readonly box: HTMLElement;
  private at: number | null = null;
  words: StudentWords['sling'];

  constructor(box: HTMLElement, words: StudentWords['sling']) {
    this.box = box;
    this.words = words;
    this.svg.setAttribute('role', 'img');
    box.append(this.svg, this.tip);
    const point = (e: PointerEvent): void => {
      const { left, right } = this.edges;
      const x = e.clientX - box.getBoundingClientRect().left;
      this.at = Math.min(SLING.with.length - 1, Math.max(0, Math.round(((x - left) / (right - left)) * (SLING.with.length - 1))));
      this.draw();
    };
    box.addEventListener('pointermove', point);
    box.addEventListener('pointerdown', point);
    box.addEventListener('pointerleave', () => {
      this.at = null;
      this.draw();
    });
    new ResizeObserver(() => this.draw()).observe(box);
  }

  private get edges(): { left: number; right: number; top: number; bottom: number } {
    return { left: 40, right: this.box.clientWidth - 14, top: 40, bottom: this.box.clientHeight - 34 };
  }

  draw(): void {
    const { with: sling, without, of, every } = SLING;
    const { left, right, top, bottom } = this.edges;
    if (right <= left) return;
    const x = (i: number): number => left + ((right - left) * i) / (sling.length - 1);
    const y = (n: number): number => bottom - ((bottom - top) * n) / of;
    this.svg.setAttribute('viewBox', `0 0 ${this.box.clientWidth} ${this.box.clientHeight}`);
    this.svg.setAttribute('aria-label', this.words.label(sling, without, of));
    this.svg.replaceChildren();
    const add = (tag: string, attrs: Record<string, string | number>, text?: string): void => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (text !== undefined) n.textContent = text;
      this.svg.append(n);
    };
    add('text', { x: 0, y: 16, fill: INK, 'font-size': 16 }, this.words.axis(of));
    for (const n of [0, of / 2, of]) {
      add('line', { x1: left, x2: right, y1: y(n), y2: y(n), stroke: n ? '#dfe3e0' : INK, 'stroke-width': 1 });
      add('text', { x: left - 9, y: y(n) + 5, fill: GREY, 'font-size': 15, 'text-anchor': 'end' }, String(n));
    }
    for (let i = 0; i < sling.length; i += 2) {
      const last = i === sling.length - 1;
      if (!last && right - x(i) < 135) continue; // the last one also says what the numbers are, and needs the room
      add('text', { x: x(i), y: bottom + 25, fill: GREY, 'font-size': 15, 'text-anchor': last ? 'end' : 'middle' }, last ? this.words.minutes(i * every) : String(i * every));
    }
    if (this.at !== null) add('line', { x1: x(this.at), x2: x(this.at), y1: top, y2: bottom, stroke: GREY, 'stroke-width': 1 });
    for (const [values, colour] of [[without, GREEN], [sling, ORANGE]] as const) {
      add('polyline', { points: values.map((n, i) => `${x(i)},${y(n)}`).join(' '), fill: 'none', stroke: colour, 'stroke-width': 3, 'stroke-linejoin': 'round' });
      values.forEach((n, i) => add('circle', { cx: x(i), cy: y(n), r: i === this.at ? 7 : 4.5, fill: colour, stroke: WHITE, 'stroke-width': 2 }));
    }
    const note = (text: string, at: number, height: number, weight = 600): void => add('text', { x: x(at), y: height, fill: INK, 'font-size': 18, 'font-weight': weight, 'text-anchor': 'end', stroke: WHITE, 'stroke-width': 5, 'paint-order': 'stroke' }, text);
    const last = sling.length - 1;
    note(this.words.without, last, Math.min(...without.slice(4).map(y)) - 16);
    note(this.words.with, last, y(Math.max(...sling.slice(4))) - 16);
    const { at } = this;
    this.tip.hidden = at === null;
    if (at === null) return;
    this.tip.textContent = this.words.tip(at * every, without[at]!, sling[at]!, of);
    const half = this.tip.offsetWidth / 2;
    this.tip.style.left = `${Math.min(Math.max(x(at), half), this.box.clientWidth - half)}px`;
  }
}
