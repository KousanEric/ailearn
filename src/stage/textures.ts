// All surfaces are drawn by the program itself when the page starts. No picture files, no licences.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { Rng } from '../sim/det.ts';

function paper(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d') as CanvasRenderingContext2D];
}
function finish(canvas: HTMLCanvasElement, color: boolean, repeat = true): Texture {
  const t = new CanvasTexture(canvas);
  if (color) t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const shade = (rgb: readonly number[], k: number, alpha = 1): string => `rgba(${rgb.map((c) => Math.round(Math.min(255, c * k))).join(',')},${alpha})`;

/** Side of the square that repeats, in metres: 72 strips of maple, 57 mm each. */
export const FLOOR_TILE = 72 * 0.057;

/** Varnished maple: colour, and how matt it is (scuffs are duller, gaps do not shine). */
export function maple(size = 2048): { color: Texture; rough: Texture } {
  const rng = new Rng(11);
  const [canvas, c] = paper(size, size);
  const [dull, r] = paper(size / 2, size / 2);
  const strips = 72;
  const h = size / strips;
  const perMetre = size / FLOOR_TILE;
  const base = [203, 163, 110];
  r.fillStyle = 'rgb(92,92,92)';
  r.fillRect(0, 0, size, size);
  for (let s = 0; s < strips; s++) {
    let x = -rng.range(0, 0.9) * perMetre;
    const start = x;
    while (x < size) {
      const last = x + 1.35 * perMetre > size + start; // the last board ends where the first one begins
      const length = last ? size + start - x : rng.range(0.35, 1.3) * perMetre;
      const tone = 1 + rng.range(-0.06, 0.045);
      const warm = rng.range(-5, 5);
      const y = s * h;
      for (const shift of [0, size]) {
        c.save();
        c.beginPath();
        c.rect(x + shift, y, length, h);
        c.clip();
        c.fillStyle = shade([base[0]! + warm, base[1]!, base[2]! - warm], tone);
        c.fillRect(x + shift, y, length, h);
        const lines = new Rng(s * 991 + Math.round(x));
        for (let g = 0; g < 9; g++) {
          c.strokeStyle = shade([128, 88, 48], 1, lines.range(0.03, 0.11));
          c.lineWidth = lines.range(0.6, 2.2);
          const gy = y + lines.range(0, h);
          const bend = lines.range(-h, h) * 0.35;
          c.beginPath();
          c.moveTo(x + shift, gy);
          c.bezierCurveTo(x + shift + length * 0.3, gy + bend, x + shift + length * 0.7, gy - bend, x + shift + length, gy + bend * 0.4);
          c.stroke();
        }
        c.restore();
        c.fillStyle = shade([90, 60, 30], 1, 0.5);
        c.fillRect(x + shift + length - 1, y, 1.4, h); // joint between two boards
      }
      if (last) break;
      x += length;
    }
    c.fillStyle = shade([90, 60, 30], 1, 0.34);
    c.fillRect(0, s * h, size, 1.2);
    r.fillStyle = 'rgba(190,190,190,0.5)';
    r.fillRect(0, (s * h) / 2, size, 0.8);
  }
  // Years of sports lessons: faint scuffs and scratches.
  for (let i = 0; i < 120; i++) {
    const x = rng.range(0, size / 2);
    const y = rng.range(0, size / 2);
    const a = rng.range(0, Math.PI);
    const l = rng.range(6, 70);
    r.strokeStyle = `rgba(200,200,200,${rng.range(0.08, 0.3)})`;
    r.lineWidth = rng.range(0.5, 2.5);
    r.beginPath();
    r.moveTo(x, y);
    r.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 4, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    r.stroke();
    if (i % 5 === 0) {
      c.strokeStyle = shade([70, 48, 30], 1, 0.09);
      c.lineWidth = rng.range(2, 5);
      c.beginPath();
      c.moveTo(2 * x, 2 * y);
      c.quadraticCurveTo(2 * x + Math.cos(a) * l + 8, 2 * y + Math.sin(a) * l, 2 * x + 2 * Math.cos(a) * l, 2 * y + 2 * Math.sin(a) * l);
      c.stroke();
    }
  }
  return { color: finish(canvas, true), rough: finish(dull, false) };
}

/** Painted wall of large blocks, as in most school gyms: only the relief, 1.6 m x 1.6 m. */
export function blocks(size = 1024): Texture {
  const rng = new Rng(5);
  const [canvas, c] = paper(size, size);
  c.fillStyle = 'rgb(150,150,150)';
  c.fillRect(0, 0, size, size);
  for (let i = 0; i < 9000; i++) {
    const v = Math.round(rng.range(128, 172));
    c.fillStyle = `rgba(${v},${v},${v},0.35)`;
    c.fillRect(rng.range(0, size), rng.range(0, size), rng.range(1, 4), rng.range(1, 4));
  }
  const row = size / 8; // 20 cm high, 40 cm wide
  c.filter = 'blur(1.2px)';
  c.strokeStyle = 'rgb(70,70,70)';
  c.lineWidth = 6;
  for (let k = 0; k <= 8; k++) {
    c.beginPath();
    c.moveTo(-9, k * row);
    c.lineTo(size + 9, k * row);
    for (let x = 0; x <= 4; x++) {
      const at = (x + (k % 2) / 2) * 2 * row;
      c.moveTo(at, k * row);
      c.lineTo(at, (k + 1) * row);
    }
    c.stroke();
  }
  return finish(canvas, false);
}

/** Plywood for the seat and the backrest. */
export function plywood(): Texture {
  const rng = new Rng(3);
  const [canvas, c] = paper(512, 512);
  c.fillStyle = 'rgb(190,146,92)';
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 130; i++) {
    const y = rng.range(-20, 532);
    c.strokeStyle = `rgba(${rng.uniform() < 0.7 ? '120,80,42' : '222,184,130'},${rng.range(0.05, 0.22)})`;
    c.lineWidth = rng.range(0.8, 5);
    const wave = rng.range(-14, 14);
    c.beginPath();
    c.moveTo(0, y);
    c.bezierCurveTo(170, y + wave, 340, y - wave, 512, y + wave * 0.5);
    c.stroke();
  }
  return finish(canvas, true);
}

/** Unbleached canvas: a coarse weave with thicker threads here and there. */
export function canvasCloth(): Texture {
  const rng = new Rng(21);
  const [canvas, c] = paper(512, 512);
  c.fillStyle = 'rgb(196,181,148)';
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 256; i++) {
    const [across, down] = [rng.range(0.82, 1.12), rng.range(0.82, 1.12)];
    c.fillStyle = shade([196, 181, 148], across, 0.5);
    c.fillRect(0, 2 * i, 512, 1.2);
    c.fillStyle = shade([196, 181, 148], down, 0.5);
    c.fillRect(2 * i, 0, 1.2, 512);
  }
  const t = finish(canvas, true);
  t.repeat.set(3, 3);
  return t;
}
/** Short, dense carpet, as it is glued around logs for log rolling. */
export function carpet(): Texture {
  const rng = new Rng(9);
  const [canvas, c] = paper(512, 512);
  c.fillStyle = 'rgb(112,94,68)';
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 26000; i++) {
    const k = rng.range(0.55, 1.4);
    c.fillStyle = shade([112, 94, 68], k, 0.55);
    c.fillRect(rng.range(0, 512), rng.range(0, 512), rng.range(1, 2.4), rng.range(1, 4));
  }
  const t = finish(canvas, true);
  t.repeat.set(3, 6);
  return t;
}

/**
 * What the sun paints on the floor: tall windows with bars, slightly out of focus,
 * because the windows are far away and the sun is not a point.
 * `share`: how large three windows are in the picture. A wider beam needs smaller windows to paint the same floor.
 */
export function windowLight(size = 1024, windows = 3, share = 1): Texture {
  const [canvas, c] = paper(size, size);
  const haze = 'rgb(12,12,13)'; // a little light finds its way everywhere
  c.fillStyle = haze;
  c.fillRect(0, 0, size, size);
  c.filter = `blur(${(size * share) / 330}px)`;
  const w = size * share * 0.225;
  const h = size * share * 0.74;
  const top = (size - h) / 2;
  for (let n = 0; n < windows; n++) {
    const left = size * (0.5 + (n - (windows - 1) / 2) * 0.2825 * share) - w / 2;
    c.fillStyle = 'rgb(255,255,255)';
    c.fillRect(left, top, w, h);
    c.fillStyle = 'rgb(28,28,30)';
    const bar = size * share * 0.0062;
    for (let i = 1; i < 3; i++) c.fillRect(left + (i * w) / 3 - bar / 2, top, bar, h);
    for (let i = 1; i < 5; i++) c.fillRect(left, top + (i * h) / 5 - bar / 2, w, bar);
  }
  return finish(canvas, true, false);
}

/** The cloth number. It measures 20 x 18 cm. */
export class NumberCloth {
  readonly texture: Texture;
  private readonly c: CanvasRenderingContext2D;
  private shown = '';
  private small = '';
  private look: 'plain' | 'solid' | 'border';
  private readonly color: string;
  private readonly size: number;
  constructor(look: 'plain' | 'solid' | 'border' = 'plain', color = '#1F4E79', size = 512) {
    this.look = look;
    this.color = color;
    this.size = size;
    const [canvas, c] = paper(size, Math.round((size * 18) / 20));
    this.c = c;
    this.texture = finish(canvas, true, false);
    this.write('');
    // The first number may be written before the font has arrived.
    void document.fonts.load('600 40px "Barlow Semi Condensed"', '0123456789').then(() => this.write(this.shown, true));
  }
  /** Another cloth for the same chest. */
  wear(look: 'plain' | 'solid' | 'border', text: string): void {
    const again = look !== this.look;
    this.look = look;
    this.write(text, again);
  }
  /** A small word below the number. */
  label(text: string): void {
    if (text === this.small) return;
    this.small = text;
    this.write(this.shown, true);
  }
  write(text: string, again = false): void {
    if (text === this.shown && text && !again) return;
    this.shown = text;
    const { c, size, look } = this;
    const h = c.canvas.height;
    c.fillStyle = look === 'solid' ? this.color : '#F4F1E8';
    c.fillRect(0, 0, size, h);
    c.strokeStyle = 'rgba(120,110,90,0.10)'; // weave
    c.lineWidth = 1;
    for (let i = 0; i < size; i += 4) {
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i, h);
      c.moveTo(0, i);
      c.lineTo(size, i);
      c.stroke();
    }
    if (look === 'border') {
      c.strokeStyle = this.color;
      c.lineWidth = size * 0.12;
      c.strokeRect(0, 0, size, h);
    }
    c.fillStyle = look === 'solid' ? '#F4F1E8' : this.color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    let px = h * (this.small ? 0.58 : 0.72);
    c.font = `600 ${px}px "Barlow Semi Condensed", system-ui, sans-serif`;
    const wide = c.measureText(text).width;
    const room = size * (look === 'border' ? 0.74 : 0.8);
    if (wide > room) px *= room / wide;
    c.font = `600 ${px}px "Barlow Semi Condensed", system-ui, sans-serif`;
    c.fillText(text, size / 2, h * (this.small ? 0.42 : 0.54));
    if (this.small) {
      c.font = `600 ${h * 0.19}px "Barlow Semi Condensed", "Noto Sans SC", system-ui, sans-serif`;
      c.fillText(this.small, size / 2, h * 0.79, room);
    }
    this.texture.needsUpdate = true;
  }
}

/** A strip of floor, 34 cm deep, that begins half a metre before the start: 0, 1, 2 ... metres. */
/** A chalk line, once around: grainy, uneven at the edges, and thinner where the hand moved faster. */
export function chalk(): Texture {
  const [w, h] = [4096, 32];
  const [canvas, c] = paper(w, h);
  const image = c.createImageData(w, h);
  const rng = new Rng(77);
  const waves = Array.from({ length: 9 }, (_, i) => ({ n: 3 + i * i * 2, at: rng.uniform() * 6.28, size: 0.5 / (1 + i * 0.6) }));
  for (let x = 0; x < w; x++) {
    const soft = waves.reduce((s, q) => s + q.size * Math.sin((2 * Math.PI * q.n * x) / w + q.at), 0);
    for (let y = 0; y < h; y++) {
      const edge = Math.min(1, (Math.min(y, h - 1 - y) + 1 + 1.6 * soft) / 5); // the line is not equally wide everywhere
      const grain = rng.uniform();
      const a = Math.max(0, edge) * (0.88 + 0.14 * soft) * (grain < 0.3 ? 0.35 : 0.75 + 0.35 * grain);
      image.data.set([246, 245, 238, Math.max(0, Math.min(255, 255 * a))], 4 * (y * w + x));
    }
  }
  c.putImageData(image, 0, 0);
  return finish(canvas, true, false);
}
export function metreMarks(length: number): Texture {
  const metre = 256;
  const [canvas, c] = paper(metre * (length + 1), Math.round(metre * 0.34));
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#1E2422';
  c.font = '600 66px "Barlow Semi Condensed", system-ui, sans-serif';
  for (let x = 0; x <= length; x++) c.fillText(x === 0 || x === length ? `${x} m` : String(x), metre * (x + 0.5), canvas.height / 2 + 4);
  return finish(canvas, true, false);
}

/** Two lines of text, painted on the floor in front of a figure: 1.3 x 0.4 m. */
export function floorText(first: string, second: string): Texture {
  const [canvas, c] = paper(832, 256);
  c.textAlign = 'center';
  c.fillStyle = '#1E2422';
  c.font = '600 104px "Barlow Semi Condensed", "Noto Sans SC", system-ui, sans-serif';
  c.fillText(first, 416, 104, 800);
  c.font = '500 88px "Barlow Semi Condensed", "Noto Sans SC", system-ui, sans-serif';
  c.fillText(second, 416, 214, 800);
  return finish(canvas, true, false);
}
