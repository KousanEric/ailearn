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
  /** Only these can be picked. Missing or null: every test. */
  brains?: ReadonlySet<number> | null;
}

/**
 * From where to where the generations go, and which of them get a number. A higher level begins where the one before ended,
 * and some ways of practising count tens of thousands of generations. `most`: numbers there is room for, after the first.
 */
export function axisOf(from: number, to: number, most: number): { begin: number; end: number; numbers: number[] } {
  const last = from === 0 ? Math.max(100, to) : Math.max(from + 1, to); // the first minutes of a training do not jump about
  for (let ten = 1; ; ten *= 10) {
    for (const step of [ten, 2 * ten, 5 * ten]) {
      const end = Math.ceil(last / step) * step;
      const next = Math.floor(from / step) + 1;
      const count = end / step - next + 1;
      if (count <= Math.max(1, most)) return { begin: from, end, numbers: [from, ...Array.from({ length: count }, (_, i) => (next + i) * step)] };
    }
  }
}

/** Joins neighbours until none of their labels overlap. `span` says from where to where the label of a group goes. */
export function joined<T>(all: readonly T[], span: (group: T[]) => readonly [from: number, to: number]): T[][] {
  const groups = all.map((one) => [one]);
  for (let i = 1; i < groups.length; ) {
    const [a, b] = [groups[i - 1]!, groups[i]!];
    const [[, end], [start]] = [span(a), span(b)];
    if (end < start) i++;
    else {
      groups.splice(i - 1, 2, [...a, ...b]);
      i = Math.max(1, i - 1); // the new label is longer and may reach the one before
    }
  }
  return groups;
}

/** The first of these heights where a line of text between `from` and `to` has the least of the curve behind it. */
export function freest(heights: readonly number[], from: number, to: number, points: readonly (readonly [x: number, y: number])[]): number {
  const crossed = (height: number): number =>
    points.filter(([x, y], i) => {
      const [before, above] = points[i - 1] ?? [x, y];
      return x >= from && before <= to && Math.max(y, above) > height - 11 && Math.min(y, above) < height + 4;
    }).length;
  const least = Math.min(...heights.map(crossed));
  return heights.find((h) => crossed(h) === least)!;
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
  private get axis(): ReturnType<typeof axisOf> {
    return axisOf(this.data.tests[0]?.generation ?? 0, this.data.trainedTo, Math.min(10, Math.floor((this.right - this.left) / 64)));
  }
  private x(generation: number, { begin, end } = this.axis): number {
    return this.left + ((this.right - this.left) * (generation - begin)) / (end - begin);
  }
  private nearest(e: PointerEvent): CurveData['tests'][number] | undefined {
    const px = e.clientX - this.box.getBoundingClientRect().left;
    let best: CurveData['tests'][number] | undefined;
    for (const t of this.data.tests) {
      if (this.data.brains && !this.data.brains.has(t.generation)) continue;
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
    const { begin, end, numbers } = this.axis;
    for (const g of numbers) {
      if (g !== begin && this.x(g) - this.left < (g === end ? 130 : 110)) continue; // "generation 0" needs the room
      add('text', { ...label, x: this.x(g), y: h - 4, 'text-anchor': g === begin ? 'start' : g === end ? 'end' : 'middle' }, g === begin ? this.words.from(g) : String(g));
    }
    // Where training is right now, ahead of the last tested point.
    add('line', { x1: this.left, x2: Math.max(this.left, this.x(trainedTo)), y1: bottom, y2: bottom, stroke: INK, 'stroke-width': 2 });
    for (const g of this.data.marks ?? []) add('line', { x1: this.x(g), x2: this.x(g), y1: bottom, y2: bottom + 6, stroke: INK, 'stroke-width': 2 });
    if (showing !== null) add('line', { x1: this.x(showing), x2: this.x(showing), y1: top - 6, y2: bottom, stroke: INK, 'stroke-width': 1 });
    const points = tests.map((t) => [this.x(t.generation), y(t.passed / t.of)] as const);
    if (points.length > 1) add('polyline', { points: points.join(' '), fill: 'none', stroke: BLUE, 'stroke-width': 2, 'stroke-linejoin': 'round' });
    // Hundreds of tests on a small screen: smaller points, or nobody could see the line.
    const crowded = tests.length > (this.right - this.left) / 9;
    for (const t of tests) {
      const on = t.generation === showing;
      add('circle', { cx: this.x(t.generation), cy: y(t.passed / t.of), r: on ? 6 : crowded ? 1.5 : 4, fill: on ? INK : BLUE, stroke: PAPER, 'stroke-width': on || !crowded ? 2 : 0 });
    }
    // Several exams in a short time share one label, or nobody could read any of them.
    const write = (group: CurveData['exams']): { text: SVGTextElement; at: number; long: number } => {
      const text = add('text', { fill: INK, 'font-size': 12, stroke: PAPER, 'stroke-width': 4, 'stroke-linejoin': 'round', 'paint-order': 'stroke' }, this.words.exam(group.map((e) => e.passed), group[0]!.of)) as SVGTextElement;
      const long = text.getComputedTextLength();
      // To the right of its point if there is room, otherwise to the left, and never over the percentages.
      const x = this.x(group.at(-1)!.generation);
      const most = this.box.clientWidth - 4 - long;
      return { text, long, at: x + 10 <= most ? x + 10 : x - 10 - long >= this.left ? x - 10 - long : Math.max(this.left, most) };
    };
    const span = (group: CurveData['exams']): [number, number] => {
      const { text, at, long } = write(group);
      text.remove();
      return [at, at + long + 8];
    };
    for (const group of joined(exams, span)) {
      const { text, at, long } = write(group);
      text.setAttribute('x', String(at));
      text.setAttribute('y', String(freest([y(0.5) - 6, bottom - 7, top + 13], at, at + long, points)));
    }
    this.svg.setAttribute('aria-label', this.words.label(trainedTo, tests.at(-1)?.passed ?? 0, tests.at(-1)?.of ?? 20));
  }
}
