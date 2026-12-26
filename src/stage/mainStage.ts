// One figure in the gym, seen from close by, or a row of them. Only draws; never influences the training.
import { Group, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer } from 'three';
import type { EventId } from '../sim/events.ts';
import { type Bones, loadBones } from './bones.ts';
import { simToWorld } from './coords.ts';
import { Gym, setLook } from './gym.ts';
import { chalkRing } from './ring.ts';
import { floorText } from './textures.ts';
import { LANE, Track } from './track.ts';

/** Where the camera stands: seen from `at`, this far away, at this angle around and above. */
interface Shot {
  at: Vector3;
  far: number;
  around: number;
  above: number;
  /** Moves the picture sideways and up, as a share of its size, to keep room for text. */
  aside: number;
  down: number;
}
const RAD = Math.PI / 180;
/** Metres between attempts that are shown next to each other. The class has 6 rows. */
const LAYOUT = {
  chair: { gap: 1.45, inRow: 6, along: 1.3, away: 1.12 },
  backs: { gap: 1.95, inRow: 3, along: 2.2, away: 1.12 },
  // Runners need the floor in front of them: attempts are in lanes, one behind the other as seen from the wall.
  race: { gap: LANE, inRow: 3, along: 2.6, away: LANE },
  duel: { gap: 1.6, inRow: 3, along: 2.4, away: 1.2 },
  // In a group, every log points away from the viewer.
  roll: { gap: 1.7, inRow: 6, along: 1.6, away: 4.1 },
  toss: { gap: 2.7, inRow: 3, along: 3.1, away: 2.9 },
} as const satisfies Record<EventId, object>;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export class MainStage {
  readonly scene = new Scene();
  readonly bones: Promise<Bones> = loadBones('close');
  private rowBones: Promise<Bones> | null = null;
  private readonly renderer = new WebGLRenderer({ antialias: true });
  private readonly camera = new PerspectiveCamera(30, 1, 0.1, 60);
  private readonly gym: Gym;

  /** Height of the opaque strip at the bottom. The picture ends where it begins. */
  private readonly strip: () => number;
  private side = 0;
  private count = 1;
  private layout: (typeof LAYOUT)[EventId] = LAYOUT.chair;
  private from: Shot;
  private to: Shot;
  private started = -Infinity;
  /** What the visitor added by dragging and scrolling. It stays until the view changes. */
  private readonly drag = { around: 0, above: 0, zoom: 1 };
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  /** ?still: only one picture every ten seconds, for screenshots on computers that draw without a graphics chip. */
  private readonly wait = new URLSearchParams(location.search).has('still') && !location.pathname.includes('look') ? 10000 : 0;
  private drawn = -Infinity;
  private fixed = false;
  /** Pixels drawn per pixel of the page, and how long a picture takes at the moment (milliseconds). */
  private sharpness = Math.min(devicePixelRatio, 2);
  private pace = 16;
  private lastPicture = 0;
  private readonly signs = new Group();
  private readonly track = new Track();
  private readonly ring = chalkRing();
  /** Where the runners are on the track: the middle of the group, and how far the first is ahead of the last. */
  private readonly run = { x: 0, spread: 0 };
  /** The duel: the middle between the two, and how far they are apart. */
  private readonly pair = { x: 0, y: 0, apart: 1.5 };
  /** 0: they sit on the floor, 1: they stand. */
  private risen = 0;

  constructor(strip: number | (() => number) = 0) {
    this.strip = typeof strip === 'number' ? () => strip : strip;
    this.renderer.setPixelRatio(this.sharpness);
    setLook(this.renderer);
    const canvas = this.renderer.domElement;
    document.body.prepend(canvas);
    this.gym = new Gym(this.renderer, this.scene, 'close');
    this.track.root.visible = this.ring.visible = false;
    this.scene.add(this.signs, this.track.root, this.ring);
    this.from = this.to = this.best();
    addEventListener('resize', () => this.resize());
    this.resize();
    canvas.style.touchAction = 'pan-y';
    canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove = (e) => {
      if (!canvas.hasPointerCapture(e.pointerId)) return;
      this.drag.around = Math.max(-75, Math.min(60, this.drag.around - e.movementX * 0.25));
      this.drag.above = Math.max(-1.5, Math.min(55, this.drag.above + e.movementY * 0.2));
    };
    canvas.addEventListener('wheel', (e) => (this.drag.zoom = Math.max(0.5, Math.min(1.6, this.drag.zoom * Math.exp(e.deltaY * 0.001)))), { passive: true });
  }

  crowdBones(): Promise<Bones> {
    return (this.rowBones ??= loadBones('crowd'));
  }
  placeInRow(i: number, count: number): Vector3 {
    if (this.racing) return simToWorld(0, ((count - 1) / 2 - i) * LANE, 0);
    return simToWorld((i - (count - 1) / 2) * this.layout.gap - (this.layout === LAYOUT.chair ? 0.15 : 0), 0, 0);
  }
  /** Rows run along the wall, the first one in front. */
  placeInClass(i: number): Vector3 {
    const { inRow, along, away } = this.layout;
    const rows = (this.layout === LAYOUT.chair ? 36 : this.layout === LAYOUT.toss ? 12 : 18) / inRow;
    return simToWorld(((i % inRow) - (inRow - 1) / 2) * along, (Math.floor(i / inRow) - (rows - 1) / 2) * away, 0);
  }
  private get racing(): boolean {
    return this.layout === LAYOUT.race;
  }
  /** Two people need more room than one, and runners need a track. */
  set event(event: EventId) {
    if (this.layout === LAYOUT[event]) return;
    this.layout = LAYOUT[event];
    // Who tosses something high needs light up there, too.
    this.gym.light(this.racing || event === 'toss' ? 'track' : 'chair');
    this.track.root.visible = this.racing;
    Object.assign(this.run, { x: 0, spread: 0 });
    this.move(this.count);
  }
  /** The camera slowly goes along with the people in the ring and always shows both: tell it where they are, for every picture. */
  watch(places: readonly (readonly [number, number])[], seconds: number): void {
    const { pair } = this;
    const k = this.wait ? 1 : 1 - Math.exp(-seconds / 0.7);
    const middle = (axis: 0 | 1): number => places.reduce((sum, p) => sum + p[axis], 0) / places.length;
    const [a, b = a] = places as [readonly [number, number], (readonly [number, number])?];
    pair.x = mix(pair.x, middle(0), k);
    pair.y = mix(pair.y, middle(1), k);
    pair.apart = mix(pair.apart, Math.hypot(a[0] - b[0], a[1] - b[1]), k);
  }
  /** The camera slowly rises with people who stand up. */
  rise(hips: number, seconds: number): void {
    const to = Math.max(0, Math.min(1, (hips - 0.1) / 0.8));
    this.risen = this.wait ? to : mix(this.risen, to, 1 - Math.exp(-seconds / 0.6));
  }
  /** The camera goes along with the runners: tell it how far each of them has got, for every picture. */
  follow(metres: readonly number[], seconds: number): void {
    const last = Math.min(...metres);
    const first = Math.max(...metres);
    const to = { x: (first + last) / 2, spread: first - last };
    const { run } = this;
    // A new attempt starts at the start line: a cut, not a rush back along the track.
    const k = Math.abs(to.x - run.x) > 1.5 || this.wait ? 1 : 1 - Math.exp(-seconds / 0.4);
    run.x = mix(run.x, to.x, k);
    run.spread = mix(run.spread, to.spread, k);
  }
  /** Two lines on the floor in front of every figure of the row. An empty list removes them. */
  write(lines: readonly (readonly [string, string])[]): void {
    for (const m of this.signs.children as Mesh<PlaneGeometry, MeshStandardMaterial>[]) {
      m.geometry.dispose();
      m.material.map?.dispose();
      m.material.dispose();
    }
    this.signs.clear();
    // Stretched away from the viewer, like writing on a road: seen from a low camera it looks right.
    lines.forEach(([a, b], i) => {
      const m = new Mesh(new PlaneGeometry(1.3, 1), new MeshStandardMaterial({ map: floorText(a, b), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 }));
      m.rotateX(-Math.PI / 2);
      m.position.copy(this.placeInRow(i, lines.length)).add(this.racing ? simToWorld(0.85, 0, 0.003) : simToWorld(0.3, -0.95, 0.003));
      // The lanes are seen from the front: the writing is in front of the runners and faces the viewer.
      if (this.racing) {
        m.rotateOnWorldAxis(new Vector3(0, 1, 0), Math.PI / 2);
        m.scale.setScalar(0.85);
      }
      m.receiveShadow = true;
      this.signs.add(m);
    });
  }
  /** Fewer pixels when this computer cannot keep up: below 28 pictures a second. */
  private keepUp(): void {
    const now = performance.now();
    const took = now - this.lastPicture;
    this.lastPicture = now;
    if (took > 250) return; // the tab was hidden, or something is loading
    this.pace += (took - this.pace) * 0.02;
    if (this.pace < 36 || this.sharpness <= 0.75) return;
    this.sharper(Math.max(0.75, this.sharpness * 0.8));
  }
  private sharper(to: number): void {
    this.sharpness = to;
    this.pace = 16; // measure again from here
    this.renderer.setPixelRatio(to);
  }
  /** How many figures there are. The camera takes 0.8 seconds to move to its new place. */
  set people(n: number) {
    if (n !== this.count) this.move(n);
  }
  private move(n: number): void {
    this.from = this.now();
    Object.assign(this.drag, { around: 0, above: 0, zoom: 1 });
    this.count = n;
    this.sharper(Math.min(devicePixelRatio, 2));
    if (this.racing) this.track.show(n > 5 ? 6 : n, n <= 5); // a class does not start on the line
    this.ring.visible = this.layout === LAYOUT.duel && n === 1; // one attempt, which can have two people in it
    this.to = this.best();
    this.started = this.calm.matches ? -Infinity : performance.now();
  }

  /** Where the feet darken the floor. */
  private shade(): void {
    const n = this.count;
    if (n > 5) this.gym.cover(9 + this.run.spread, 7.6, this.run.x);
    else if (this.racing) this.gym.cover(3 + this.run.spread, n * LANE + 1, this.run.x);
    else if (this.ring.visible) this.gym.cover(this.pair.apart + 2.6, 3, this.pair.x);
    else if (this.layout === LAYOUT.roll) this.gym.cover(n > 1 ? n * this.layout.gap + 1 : 6.6, n > 1 ? 6.6 : 3.2);
    else if (this.layout === LAYOUT.toss) this.gym.cover(n > 1 ? n * this.layout.gap + 1 : 4.6, 4.2);
    else this.gym.cover(n > 1 ? n * this.layout.gap + 1 : 3.4, 2.2);
  }

  /** Width of a panel that covers the right side: the figure moves out of its way. */
  set sidePanel(width: number) {
    this.side = width;
    this.resize();
  }

  /**
   * Wide screens: the figure is in the right half and the left wall is free for text.
   * Phones: the text is above, so the figure is placed low, with its feet just above the strip.
   */
  private best(): Shot {
    const height = innerHeight - this.strip();
    const wide = innerWidth > innerHeight;
    const aspect = innerWidth / height;
    if (this.count > 5) return { at: simToWorld(0, -0.2, 0.55), far: Math.max(9.4 / (2 * Math.tan(15 * RAD) * aspect), 12.4), around: -76, above: 23, aside: 0, down: wide ? 0.075 : 0.19 };
    if (this.racing) {
      if (this.count > 1) {
        // From in front and from the side: the lanes stay apart in the picture, and it still shows who leads.
        const width = this.count * LANE * Math.cos(38 * RAD) + 1.6;
        return { at: simToWorld(0, 0, 0.75), far: Math.max(width / (2 * Math.tan(15 * RAD) * aspect), 6.6), around: -38, above: 13, aside: 0, down: wide ? 0.1 : 0.15 };
      }
      return wide
        ? { at: simToWorld(0.2, 0, 0.86), far: 5.1, around: -62, above: 9, aside: 0.17 - (this.side * 0.4) / innerWidth, down: 0 }
        : { at: simToWorld(0, 0, 1.15), far: 6.2, around: -62, above: 8, aside: 0, down: 0 };
    }
    if (this.count > 1) {
      const width = this.count * this.layout.gap + 1;
      const far = Math.max(width / (2 * Math.tan(15 * RAD) * aspect), this.layout === LAYOUT.chair ? 5.5 : 7.4);
      return { at: simToWorld(0, 0, 0.7), far, around: -78, above: 11, aside: 0, down: wide ? 0.14 : 0.16 };
    }
    if (this.layout === LAYOUT.duel) {
      return wide
        ? { at: simToWorld(0, 0, 0.8), far: 5.3, around: -80, above: 5, aside: 0.14 - (this.side * 0.4) / innerWidth, down: 0.02 }
        : { at: simToWorld(0, 0, 1.55), far: 8.2, around: -80, above: 5, aside: 0, down: 0 };
    }
    if (this.layout === LAYOUT.roll) {
      // Straight at the side of the log, and hardly higher than the feet on it.
      return wide
        ? { at: simToWorld(0, 0, 1.3), far: 7.2, around: -90, above: 3, aside: 0.2 - (this.side * 0.4) / innerWidth, down: 0 }
        : { at: simToWorld(0, 0, 2.85), far: 11.5, around: -90, above: 3, aside: 0, down: 0 };
    }
    if (this.layout === LAYOUT.toss) {
      // Room for the highest point above and for all three pairs of feet below.
      return wide
        ? { at: simToWorld(0, 0, 1.22), far: 6.6, around: -84, above: 1, aside: 0.17 - (this.side * 0.4) / innerWidth, down: 0 }
        : { at: simToWorld(0, 0, 1.7), far: 9, around: -84, above: 1, aside: 0, down: 0 };
    }
    if (this.layout === LAYOUT.backs) {
      return wide
        ? { at: simToWorld(0, 0, 0.76), far: 4.9, around: -76, above: 1.5, aside: 0.17 - (this.side * 0.4) / innerWidth, down: 0 }
        : { at: simToWorld(0, 0, 1.1), far: 6.2, around: -76, above: 3, aside: 0, down: 0 };
    }
    return wide
      ? { at: simToWorld(0.12, 0, 0.8), far: 4.36, around: -54.5, above: 2.4, aside: 0.18 - (this.side * 0.4) / innerWidth, down: 0 }
      : { at: simToWorld(0.12, 0, 1.1), far: 5.3, around: -57, above: 1.5, aside: 0, down: 0 };
  }
  private now(): Shot {
    const t = Math.min(1, (performance.now() - this.started) / 800);
    const k = t * t * (3 - 2 * t);
    const { from: a, to: b } = this;
    return {
      at: a.at.clone().lerp(b.at, k),
      far: mix(a.far, b.far, k) * this.drag.zoom,
      around: mix(a.around, b.around, k) + this.drag.around,
      above: Math.max(0.5, mix(a.above, b.above, k) + this.drag.above),
      aside: mix(a.aside, b.aside, k),
      down: mix(a.down, b.down, k),
    };
  }
  private resize(): void {
    this.to = this.from = this.best();
    this.renderer.setSize(innerWidth, innerHeight - this.strip());
    this.drawn = -Infinity;
  }

  /** For looking around while working on the pictures. */
  look(from: readonly [number, number, number], at: readonly [number, number, number]): void {
    this.fixed = true;
    this.camera.clearViewOffset();
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(simToWorld(...from));
    this.camera.lookAt(simToWorld(...at));
  }

  render(): void {
    if (performance.now() - this.drawn < this.wait) return;
    if (!this.wait) this.keepUp();
    if (!this.fixed) {
      const s = this.now();
      if (this.racing) {
        s.at.x += this.run.x;
        s.far += this.run.spread * 1.1;
      }
      if (this.ring.visible) {
        s.at.add(simToWorld(this.pair.x, this.pair.y, 0));
        s.far += Math.max(0, this.pair.apart - 1.2);
      }
      if (this.layout === LAYOUT.backs && this.count === 1) s.at.y += 0.3 * (this.risen - 0.7);
      const [w, h] = [innerWidth, innerHeight - this.strip()];
      const flat = Math.cos(s.above * RAD) * s.far;
      this.camera.position.copy(s.at).add(simToWorld(flat * Math.cos(s.around * RAD), flat * Math.sin(s.around * RAD), Math.sin(s.above * RAD) * s.far));
      this.camera.lookAt(s.at);
      this.camera.aspect = w / h;
      this.camera.setViewOffset(w, h, -s.aside * w, -s.down * h, w, h); // also updates the projection
    }
    this.shade();
    this.gym.update();
    this.gym.draw(this.camera);
    this.drawn = performance.now();
  }
}
