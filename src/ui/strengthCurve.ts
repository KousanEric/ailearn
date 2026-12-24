// The strength of every tested generation, with its margin of error. Also the timeline: click a point to choose it.
// It begins where the duels begin: before that there were no opponents.
import type { Strength } from '../train/strength.ts';
import { EN, type Words } from './words.ts';

const NS = 'http://www.w3.org/2000/svg';
const [BLUE, INK, INK2, PAPER, LINE] = ['#1F4E79', '#1E2422', '#5C6662', '#F6F6F1', '#D9DBD3'];

export interface Point extends Strength {
  generation: number;
  winRate: number;
}
export class StrengthCurve {
  words: Words['duels'] = EN.duels;
  private readonly box: HTMLElement;
  private readonly svg = document.createElementNS(NS, 'svg');
  private readonly tip = Object.assign(document.createElement('div'), { className: 'tip', hidden: true });
  private points: readonly Point[] = [];
  private showing: number | null = null;
  private readonly left = 52;

  constructor(box: HTMLElement, onPick: (generation: number) => void) {
    this.box = box;
    for (const side of ['width', 'height']) this.svg.setAttribute(side, '100%');
    this.svg.setAttribute('role', 'img');
    box.append(this.svg, this.tip);
    box.addEventListener('pointermove', (e) => {
      const p = this.nearest(e);
      if (!p) return;
      this.tip.hidden = false;
      this.tip.textContent = this.words.tip(p.generation, Math.round(p.points), Math.round(p.giveOrTake), Math.round(100 * p.winRate));
      this.tip.style.left = `${Math.min(Math.max(this.x(p.generation), 170), box.clientWidth - 170)}px`;
    });
    box.addEventListener('pointerleave', () => (this.tip.hidden = true));
    box.addEventListener('pointerdown', (e) => {
      const p = this.nearest(e);
      if (p) onPick(p.generation);
    });
    addEventListener('resize', () => this.draw());
  }
  update(points: readonly Point[], showing: number | null): void {
    this.points = points;
    this.showing = showing;
    this.draw();
  }

  private x(generation: number): number {
    const from = this.points[0]?.generation ?? 0;
    const to = Math.max(from + 1, this.points.at(-1)?.generation ?? 1);
    return this.left + 8 + ((this.box.clientWidth - 24 - this.left) * (generation - from)) / (to - from);
  }
  private nearest(e: PointerEvent): Point | undefined {
    const px = e.clientX - this.box.getBoundingClientRect().left;
    return this.points.reduce<Point | undefined>((best, p) => (!best || Math.abs(this.x(p.generation) - px) < Math.abs(this.x(best.generation) - px) ? p : best), undefined);
  }
  private draw(): void {
    const { points, showing, words } = this;
    this.svg.replaceChildren();
    const first = points[0];
    if (!first) return;
    const add = (tag: string, attrs: Record<string, string | number>, text?: string): void => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (text !== undefined) n.textContent = text;
      this.svg.append(n);
    };
    const [top, bottom] = [20, this.box.clientHeight - 22];
    const [low, high] = [Math.min(1000, ...points.map((p) => p.points - p.giveOrTake)), Math.max(1200, ...points.map((p) => p.points + p.giveOrTake))];
    const step = [100, 200, 500, 1000, 2000].find((s) => (high - low) / s <= 4) ?? 5000;
    const [from, to] = [Math.floor(low / step) * step, Math.ceil(high / step) * step];
    const y = (v: number): number => bottom - ((bottom - top) * (v - from)) / (to - from);
    const label = { fill: INK2, 'font-size': 12 };
    for (let v = from; v <= to; v += step) {
      add('line', { x1: this.left, x2: this.box.clientWidth - 16, y1: y(v), y2: y(v), stroke: v === 1000 ? INK2 : LINE, 'stroke-width': 1 });
      add('text', { ...label, x: this.left - 8, y: y(v) + 4, 'text-anchor': 'end' }, String(v));
    }
    add('text', { ...label, x: 0, y: 10 }, words.axis);
    add('text', { ...label, x: this.left + 8, y: bottom + 18 }, `${first.generation} · ${words.begin}`);
    const last = points.at(-1)!;
    if (last !== first) add('text', { ...label, x: this.box.clientWidth - 16, y: bottom + 18, 'text-anchor': 'end' }, `${words.generationAxis} ${last.generation}`);
    add('line', { x1: this.x(first.generation), x2: this.x(first.generation), y1: top, y2: bottom + 6, stroke: INK2, 'stroke-width': 1, 'stroke-dasharray': '3 3' });
    for (const p of points) add('line', { x1: this.x(p.generation), x2: this.x(p.generation), y1: y(p.points - p.giveOrTake), y2: y(p.points + p.giveOrTake), stroke: BLUE, 'stroke-width': 2, opacity: 0.3 });
    if (points.length > 1) add('polyline', { points: points.map((p) => `${this.x(p.generation)},${y(p.points)}`).join(' '), fill: 'none', stroke: BLUE, 'stroke-width': 2, 'stroke-linejoin': 'round' });
    for (const p of points) {
      const on = p.generation === showing;
      add('circle', { cx: this.x(p.generation), cy: y(p.points), r: on ? 6 : 4, fill: on ? INK : BLUE, stroke: PAPER, 'stroke-width': 2 });
    }
    this.svg.setAttribute('aria-label', words.tip(last.generation, Math.round(last.points), Math.round(last.giveOrTake), Math.round(100 * last.winRate)));
  }
}
