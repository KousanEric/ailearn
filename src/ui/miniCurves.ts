// Small success curves for one room: one line per AI, by hours of practice. Straight lines between real tests.
import type { LiveAi } from '../train/exported.ts';

const NS = 'http://www.w3.org/2000/svg';
const DASH = ['', '6 3', '2 3', '9 3 2 3', '1 5'];

export class MiniCurves {
  private readonly svg = document.createElementNS(NS, 'svg');
  private readonly box: HTMLElement;
  private ais: LiveAi[] = [];

  constructor(box: HTMLElement) {
    this.box = box;
    this.svg.setAttribute('width', '100%');
    this.svg.setAttribute('height', '100%');
    this.svg.setAttribute('role', 'img');
    box.append(this.svg);
    addEventListener('resize', () => this.draw());
  }

  update(ais: LiveAi[]): void {
    this.ais = ais;
    this.draw();
  }

  private draw(): void {
    const w = this.box.clientWidth;
    const h = this.box.clientHeight;
    const [left, right, top, bottom] = [34, w - 14, 8, h - 15];
    const hours = this.ais[0]?.budgetHours ?? 1;
    const x = (v: number): number => left + ((right - left) * v) / hours;
    const y = (share: number): number => bottom - (bottom - top) * share;
    this.svg.replaceChildren();
    const add = (tag: string, attrs: Record<string, string | number>, text?: string): void => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (text !== undefined) n.textContent = text;
      this.svg.append(n);
    };
    const label = { fill: '#5C6662', 'font-size': 11 };
    for (const s of [0, 1]) {
      add('line', { x1: left, x2: right, y1: y(s), y2: y(s), stroke: '#CFD2C8', 'stroke-width': 1 });
      add('text', { ...label, x: left - 5, y: y(s) + 4, 'text-anchor': 'end' }, `${s * 100}%`);
    }
    add('text', { ...label, x: left, y: h - 2 }, '0 h');
    add('text', { ...label, x: right, y: h - 2, 'text-anchor': 'end' }, `${Math.round(hours)} h`);
    for (const ai of this.ais) {
      const last = ai.tests.at(-1);
      if (!last) continue;
      const points = ai.tests.map((t) => `${x(Math.min(t.simHours, hours)).toFixed(1)},${y(t.passed / t.of).toFixed(1)}`).join(' ');
      add('polyline', { points, fill: 'none', stroke: '#1F4E79', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-dasharray': DASH[(ai.number - 1) % DASH.length] as string });
      if (last.passed > 0) add('text', { fill: '#1E2422', 'font-size': 11, x: Math.min(right + 3, x(Math.min(last.simHours, hours)) + 4), y: y(last.passed / last.of) + 4 }, String(ai.number));
    }
    this.svg.setAttribute('aria-label', this.ais.map((a) => `AI ${a.number}: latest test ${a.tests.at(-1)?.passed ?? 0} of 20 after ${a.simHours.toFixed(1)} hours`).join('. '));
  }
}
