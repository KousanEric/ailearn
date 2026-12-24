// Success rate over generations. The curve is also the timeline: click or drag to pick a generation.
// Points are the real tests, joined by straight lines. No smoothing.
import { EN, type Words } from './words.ts';

const NS = 'http://www.w3.org/2000/svg';
const BLUE = '#1F4E79';
const INK = '#1E2422';
const INK2 = '#5C6662';
const PAPER = '#F6F6F1';

export interface CurveData {
  tests: { generation: number; passed: number; of: number; median: number }[];
  exams: { generation: number; passed: number; of: number }[];
  /** Where training is now; may be ahead of the last test. */
  trainedTo: number;
  showing: number | null;
  /** Generations where something worth telling happened. */
  marks?: number[];
}

export class Curve {
  private readonly svg = document.createElementNS(NS, 'svg');
  private readonly tip = document.createElement('div');
  private data: CurveData = { tests: [], exams: [], trainedTo: 0, showing: null };
  private readonly onPick: (generation: number) => void;
  private readonly box: HTMLElement;
  words: Words['curve'] = EN.curve;
  /** Writes a result with its unit. */
  amount = (n: number): string => EN.amount(n, 'seconds');

  constructor(box: HTMLElement, onPick: (generation: number) => void) {
    this.box = box;
    this.onPick = onPick;
    this.svg.setAttribute('width', '100%');
    this.svg.setAttribute('height', '100%');
    this.svg.setAttribute('role', 'img');
    this.tip.className = 'tip';
    this.tip.hidden = true;
    box.append(this.svg, this.tip);
    box.addEventListener('pointermove', (e) => {
      const t = this.nearest(e);
      if (!t) return;
      this.tip.hidden = false;
      this.tip.textContent = this.words.tip(t.generation, t.passed, t.of, this.amount(t.median));
      const x = this.x(t.generation);
      this.tip.style.left = `${Math.min(Math.max(x, 110), this.box.clientWidth - 110)}px`;
      if (e.buttons === 1) this.onPick(t.generation);
    });
    box.addEventListener('pointerleave', () => (this.tip.hidden = true));
    box.addEventListener('pointerdown', (e) => {
      const t = this.nearest(e);
      if (t) this.onPick(t.generation);
    });
    addEventListener('resize', () => this.draw());
  }

  update(data: CurveData): void {
    this.data = data;
    this.draw();
  }

  private readonly left = 44;
  private get right(): number {
    return this.box.clientWidth - 16;
  }
  private get end(): number {
    return Math.max(100, Math.ceil(Math.max(this.data.trainedTo, 1) / 50) * 50);
  }
  private x(generation: number): number {
    return this.left + ((this.right - this.left) * generation) / this.end;
  }
  private nearest(e: PointerEvent): CurveData['tests'][number] | undefined {
    const px = e.clientX - this.box.getBoundingClientRect().left;
    let best: CurveData['tests'][number] | undefined;
    for (const t of this.data.tests) {
      if (!best || Math.abs(this.x(t.generation) - px) < Math.abs(this.x(best.generation) - px)) best = t;
    }
    return best;
  }

  private draw(): void {
    const { tests, exams, trainedTo, showing } = this.data;
    const h = this.box.clientHeight;
    const top = 12;
    const bottom = h - 22;
    const y = (share: number): number => bottom - (bottom - top) * share;
    this.svg.replaceChildren();
    const add = (tag: string, attrs: Record<string, string | number>, text?: string): SVGElement => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (text !== undefined) n.textContent = text;
      this.svg.append(n);
      return n;
    };
    const label = { fill: INK2, 'font-size': 12 };
    for (const s of [0, 0.5, 1]) {
      add('line', { x1: this.left, x2: this.right, y1: y(s), y2: y(s), stroke: '#D9DBD3', 'stroke-width': 1 });
      add('text', { ...label, x: this.left - 8, y: y(s) + 4, 'text-anchor': 'end' }, `${s * 100}%`);
    }
    for (let g = 0; g <= this.end; g += this.end > 200 ? 100 : 50) {
      add('text', { ...label, x: this.x(g), y: h - 4, 'text-anchor': g === 0 ? 'start' : g === this.end ? 'end' : 'middle' }, g === 0 ? this.words.first : String(g));
    }
    // Where training is right now, ahead of the last tested point.
    add('line', { x1: this.left, x2: this.x(trainedTo), y1: bottom, y2: bottom, stroke: INK, 'stroke-width': 2 });
    for (const g of this.data.marks ?? []) add('line', { x1: this.x(g), x2: this.x(g), y1: bottom, y2: bottom + 6, stroke: INK, 'stroke-width': 2 });
    if (showing !== null) add('line', { x1: this.x(showing), x2: this.x(showing), y1: top - 6, y2: bottom, stroke: INK, 'stroke-width': 1 });
    if (tests.length > 1) {
      const points = tests.map((t) => `${this.x(t.generation)},${y(t.passed / t.of)}`).join(' ');
      add('polyline', { points, fill: 'none', stroke: BLUE, 'stroke-width': 2, 'stroke-linejoin': 'round' });
    }
    for (const t of tests) {
      const on = t.generation === showing;
      add('circle', { cx: this.x(t.generation), cy: y(t.passed / t.of), r: on ? 6 : 4, fill: on ? INK : BLUE, stroke: PAPER, 'stroke-width': 2 });
    }
    for (const e of exams) {
      // To the right of its point if there is room, otherwise to the left, and never over the percentages.
      const x = this.x(e.generation);
      const text = add('text', { fill: INK, 'font-size': 12, y: y(0.5) - 6 }, this.words.exam(e.passed, e.of)) as SVGTextElement;
      const long = text.getComputedTextLength();
      const most = this.box.clientWidth - 4 - long;
      const at = x + 10 <= most ? x + 10 : x - 10 - long >= this.left ? x - 10 - long : Math.max(this.left, most);
      text.setAttribute('x', String(at));
    }
    this.svg.setAttribute('aria-label', this.words.label(trainedTo, tests.at(-1)?.passed ?? 0, tests.at(-1)?.of ?? 20));
  }
}
