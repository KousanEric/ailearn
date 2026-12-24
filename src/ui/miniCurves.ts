// How long the chair was held, by hours of practice: a thin line for every AI, a thick one for the room's average.
// Straight lines between real tests, no smoothing.
import type { LiveAi } from '../train/exported.ts';

const NS = 'http://www.w3.org/2000/svg';
const GOAL = 10;

/** Average over the AIs of a room, only where all of them have been tested. */
export function roomAverage(ais: readonly Pick<LiveAi, 'tests' | 'finished'>[]): { hours: number; seconds: number }[] {
  const out: { hours: number; seconds: number }[] = [];
  const longest = Math.max(0, ...ais.map((a) => a.tests.length));
  for (let i = 0; i < longest; i++) {
    // An AI that has finished keeps its last result: it does not practise any more.
    const points = ais.map((a) => a.tests[i] ?? (a.finished ? a.tests.at(-1) : undefined));
    if (points.some((p) => !p)) break;
    const at = ais.flatMap((a) => (a.tests[i] ? [a.tests[i]!.simHours] : []));
    out.push({ hours: at.reduce((s, x) => s + x, 0) / at.length, seconds: points.reduce((s, p) => s + p!.median, 0) / points.length });
  }
  return out;
}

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

  private axis: (hours: string) => string = (h) => `${h} h`;

  update(ais: LiveAi[], axis: (hours: string) => string): void {
    this.ais = ais;
    this.axis = axis;
    this.draw();
  }

  private draw(): void {
    const w = this.box.clientWidth;
    const h = this.box.clientHeight;
    const [left, right, top, bottom] = [34, w - 14, 8, h - 15];
    const hours = this.ais[0]?.budgetHours || 1;
    const x = (v: number): number => left + ((right - left) * Math.min(v, hours)) / hours;
    const y = (seconds: number): number => bottom - ((bottom - top) * Math.min(seconds, GOAL)) / GOAL;
    this.svg.replaceChildren();
    const add = (tag: string, attrs: Record<string, string | number>, text?: string): void => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (text !== undefined) n.textContent = text;
      this.svg.append(n);
    };
    const label = { fill: '#5C6662', 'font-size': 11 };
    for (const s of [0, GOAL]) {
      add('line', { x1: left, x2: right, y1: y(s), y2: y(s), stroke: '#CFD2C8', 'stroke-width': 1 });
      add('text', { ...label, x: left - 5, y: y(s) + 4, 'text-anchor': 'end' }, `${s} s`);
    }
    add('text', { ...label, x: left, y: h - 2 }, '0 h');
    add('text', { ...label, x: right, y: h - 2, 'text-anchor': 'end' }, this.axis(String(+hours.toFixed(1))));
    const line = (points: string, width: number, color: string): void => add('polyline', { points, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linejoin': 'round' });
    for (const ai of this.ais) line(ai.tests.map((t) => `${x(t.simHours).toFixed(1)},${y(t.median).toFixed(1)}`).join(' '), 1, '#9DB2C6');
    const average = roomAverage(this.ais);
    line(average.map((p) => `${x(p.hours).toFixed(1)},${y(p.seconds).toFixed(1)}`).join(' '), 2.5, '#1F4E79');
    this.svg.setAttribute('aria-label', `Average hold ${(average.at(-1)?.seconds ?? 0).toFixed(1)} of ${GOAL} seconds.`);
  }
}
