// Several rooms side by side in one 3D world, each drawn into its own part of the page.
import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import type { ModelInfo } from '../sim/modelInfo.ts';
import { simToWorld } from './coords.ts';
import { Crowd } from './figure.ts';

const SPACING = 7; // between room centres, metres
const WIDTH = 5.6;
const DEPTH = 2.8;
const HEIGHT = 2.5;

export class RoomsStage {
  readonly crowds: Crowd[];
  private readonly scene = new Scene();
  private readonly renderer: WebGLRenderer;
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 40);
  private readonly views: HTMLElement[];

  constructor(canvas: HTMLCanvasElement, info: ModelInfo, views: HTMLElement[], perRoom: number) {
    this.views = views;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    // Kept cheap on purpose: this page usually runs next to the training it shows.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    const middle = ((views.length - 1) * SPACING) / 2;
    const sun = new DirectionalLight('#FFF1D6', 2.4);
    sun.position.copy(simToWorld(middle - 2, -5, 6));
    sun.target.position.copy(simToWorld(middle, 0, 0));
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 1024);
    Object.assign(sun.shadow.camera, { left: -middle - 4, right: middle + 4, top: 4, bottom: -4, near: 1, far: 16 });
    sun.shadow.bias = -0.0005;
    this.scene.add(sun, sun.target, new HemisphereLight('#FFFFFF', '#B99C74', 1.2), new AmbientLight('#FFFFFF', 0.6));

    const paint = (color: string): MeshStandardMaterial => new MeshStandardMaterial({ color: new Color(color), roughness: 0.85 });
    const floor = paint('#C8A06A');
    const upper = paint('#ECEDE6');
    const lower = paint('#7FA08D');
    this.crowds = views.map((_, r) => {
      const x = r * SPACING;
      const box = (w: number, d: number, h: number, cx: number, cy: number, cz: number, m: MeshStandardMaterial): void => {
        const mesh = new Mesh(new BoxGeometry(w, h, d), m);
        mesh.position.copy(simToWorld(x + cx, cy, cz));
        mesh.receiveShadow = true;
        this.scene.add(mesh);
      };
      const back = DEPTH / 2;
      box(WIDTH + 0.2, DEPTH + 1.4, 0.1, 0, -0.7, -0.05, floor);
      box(WIDTH, 0.1, 1, 0, back, 0.5, lower);
      box(WIDTH, 0.1, HEIGHT - 1, 0, back, 1 + (HEIGHT - 1) / 2, upper);
      for (const side of [-1, 1]) {
        box(0.1, DEPTH, 1, (side * WIDTH) / 2, 0, 0.5, lower);
        box(0.1, DEPTH, HEIGHT - 1, (side * WIDTH) / 2, 0, 1 + (HEIGHT - 1) / 2, upper);
      }
      const crowd = new Crowd(info, perRoom);
      crowd.members.forEach((m, i) => {
        // Alternate lanes, so someone falling backwards does not land in a neighbour.
        const step = (WIDTH - 0.6) / perRoom;
        m.root.position.copy(simToWorld(x - 0.25 + (i - (perRoom - 1) / 2) * step, i % 2 ? 0.45 : -0.35, 0));
      });
      const holder = new Group();
      holder.add(crowd.root);
      this.scene.add(holder);
      return crowd;
    });
  }

  render(): void {
    const { renderer, camera } = this;
    const w = innerWidth;
    const h = innerHeight;
    if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()) || renderer.domElement.height !== Math.floor(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
    }
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    for (const c of this.crowds) {
      c.update();
      c.root.visible = true;
    }
    renderer.shadowMap.needsUpdate = true; // once per frame, with everybody in it
    this.views.forEach((el, r) => {
      const b = el.getBoundingClientRect();
      if (b.bottom < 0 || b.top > h || b.width === 0) return;
      const aspect = b.width / b.height;
      camera.aspect = aspect;
      // Far enough back to see the full width of the room, whatever the shape of its picture.
      const half = Math.tan((camera.fov * Math.PI) / 360);
      const distance = Math.max((WIDTH + 0.1) / 2 / (half * aspect), 1.15 / half);
      camera.position.copy(simToWorld(r * SPACING, -distance - 0.6, 1.35));
      camera.lookAt(simToWorld(r * SPACING, 0, 0.95));
      camera.updateProjectionMatrix();
      renderer.setViewport(b.left, h - b.bottom, b.width, b.height);
      renderer.setScissor(b.left, h - b.bottom, b.width, b.height);
      renderer.render(this.scene, camera);
      if (r === 0) for (const c of this.crowds) c.root.visible = false;
      else (this.crowds[r] as Crowd).root.visible = false;
      const next = this.crowds[r + 1];
      if (next) next.root.visible = true;
    });
  }
}
