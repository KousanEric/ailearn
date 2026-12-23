// The "Advanced" panel: things most visitors never need.
import type { History } from '../train/history.ts';
import type { Words } from './words.ts';

export interface Settings {
  workers: number;
  savePower: boolean;
  slow: boolean;
}
export interface Actions {
  change(s: Settings): void;
  openSeed(seed: number): void;
  retest(): Promise<string>;
  exportRun(kind: 'json' | 'csv'): void;
  restart(): void;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
};

export class AdvancedPanel {
  private readonly box: HTMLElement;
  private readonly parts = make('dl');
  private readonly erase = make('div', { className: 'row full' });
  private readonly note = make('p', { id: 'retested' });
  private shown = '';

  constructor(box: HTMLElement) {
    this.box = box;
  }

  build(w: Words, s: Settings, seed: number, most: number, canTrain: boolean, act: Actions): void {
    const change = (): void => act.change({ workers: Math.min(most, Math.max(1, Math.round(Number(workers.value)) || 1)), savePower: save.checked, slow: slow.checked });
    const workers = make('input', { id: 'workers', type: 'number', min: '1', max: String(most), value: String(s.workers), onchange: change });
    const save = make('input', { id: 'savePower', type: 'checkbox', checked: s.savePower, onchange: change });
    const slow = make('input', { id: 'slow', type: 'checkbox', checked: s.slow, onchange: change });
    const seedBox = make('input', { id: 'seed', type: 'number', min: '1', max: '999999', value: String(seed) });
    const openSeed = (): void => {
      const n = Number(seedBox.value);
      if (Number.isInteger(n) && n >= 1 && n <= 999999) act.openSeed(n);
      else seedBox.value = String(seed);
    };
    const retest = make('button', { id: 'retest', textContent: w.retest });
    retest.onclick = async () => {
      retest.disabled = true;
      this.note.textContent = w.retesting;
      this.note.textContent = await act.retest();
      retest.disabled = false;
    };
    this.note.textContent = '';
    this.shown = '';
    this.askRestart(w, 0, act, false);
    this.box.replaceChildren(
      make('label', {}, w.slowMotion, slow),
      ...(canTrain ? [make('label', {}, w.workers, workers), make('label', {}, w.save, save)] : []),
      make('label', {}, w.seed, make('span', { className: 'row' }, seedBox, make('button', { id: 'openSeed', textContent: w.open, onclick: openSeed }))),
      make('small', { textContent: w.seedHint, style: 'display:block' } as object),
      make('div', {}, w.parts, this.parts),
      retest,
      this.note,
      make(
        'div',
        { className: 'row full' },
        make('button', { id: 'exportJson', textContent: w.exportJson, onclick: () => act.exportRun('json') }),
        make('button', { id: 'exportCsv', textContent: w.exportCsv, onclick: () => act.exportRun('csv') }),
      ),
      ...(canTrain ? [this.erase] : []),
    );
  }

  /** Deleting always takes two clicks, and the second one says exactly what is lost. */
  private askRestart(w: Words, generation: number, act: Actions, asking: boolean): void {
    if (!asking) {
      this.erase.replaceChildren(make('button', { id: 'restart', textContent: w.restart, onclick: () => this.askRestart(w, this.generation, act, true) }));
      return;
    }
    this.erase.replaceChildren(
      make('span', {}, w.restartAsk(generation)),
      make('button', { id: 'restartNo', textContent: w.restartNo, onclick: () => this.askRestart(w, 0, act, false) }),
      make('button', {
        id: 'restartYes',
        textContent: w.restartYes,
        onclick: () => {
          act.restart();
          this.askRestart(w, 0, act, false);
        },
      }),
    );
  }
  private generation = 0;

  update(w: Words, h: History): void {
    this.generation = h.generation;
    const text = h.parts ? Object.entries(h.parts).filter(([, v]) => v !== 0) : [];
    const key = JSON.stringify(text);
    if (key === this.shown) return;
    this.shown = key;
    this.parts.replaceChildren(...text.flatMap(([name, v]) => [make('dt', { textContent: w.partNames[name] ?? name }), make('dd', { textContent: v.toFixed(2) })]));
  }
}
