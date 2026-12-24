// Five groups of figures, each drawn into its own part of the page. All stand in the same gym:
// one group is shown at a time, so five pictures need only one floor, one wall and one sun.
import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { EventId } from '../sim/events.ts';
import type { ModelInfo } from '../sim/modelInfo.ts';
import type { Bones } from './bones.ts';
import { simToWorld } from './coords.ts';
import { Crowd } from './figure.ts';
import { Gym, setLook } from './gym.ts';

/** Metres from one attempt to the next, and how much the lanes are apart: someone falling backwards must not land in a neighbour. */
const LAYOUT: Record<EventId, { step: number; lanes: readonly [number, number]; high: number }> = {
  chair: { step: 1, lanes: [-0.35, 0.45], high: 1.76 },
  backs: { step: 1.5, lanes: [-0.35, 0.45], high: 1.95 },
  race: { step: 1.1, lanes: [-0.6, 0.6], high: 2 },
};

export class RoomsStage {
  readonly crowds: Crowd[];
  private readonly scene = new Scene();
  private readonly renderer: WebGLRenderer;
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 60);
  private readonly gym: Gym;
  private readonly views: HTMLElement[];
  /** Metres that have to be visible: fewer figures are shown from closer by. */
  private readonly width: number;
  private readonly high: number;

  constructor(canvas: HTMLCanvasElement, event: EventId, info: ModelInfo, bones: Bones, views: HTMLElement[], perRoom: number) {
    this.views = views;
    const { step, lanes, high } = LAYOUT[event];
    this.width = 0.6 + perRoom * step;
    this.high = high;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    // Kept cheap on purpose: this page usually runs next to the training it shows.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
    setLook(this.renderer);
    this.gym = new Gym(this.renderer, this.scene, 'crowd');
    this.crowds = views.map(() => {
      const crowd = new Crowd(info, bones, perRoom);
      crowd.members.forEach((m, i) => {
        m.root.position.copy(simToWorld((event === 'chair' ? -0.25 : 0) + (i - (perRoom - 1) / 2) * step, lanes[i % 2 ? 1 : 0], 0));
      });
      crowd.root.visible = false;
      this.scene.add(crowd.root);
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
    // Drawing the gym leaves its own opaque colour behind. The page between the pictures must stay see-through.
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    this.views.forEach((el, r) => {
      const b = el.getBoundingClientRect();
      if (b.bottom < 0 || b.top > h || b.width === 0) return;
      const crowd = this.crowds[r] as Crowd;
      crowd.update();
      crowd.root.visible = true;
      renderer.setScissorTest(false);
      this.gym.update();
      const aspect = b.width / b.height;
      camera.aspect = aspect;
      // Far enough back to see the full width of the group, whatever the shape of its picture.
      const half = Math.tan((camera.fov * Math.PI) / 360);
      const distance = Math.max((this.width + 0.1) / 2 / (half * aspect), this.high / 2 / half);
      camera.position.copy(simToWorld(0.9, -distance - 0.6, 1.35));
      camera.lookAt(simToWorld(0, 0, 0.74));
      camera.updateProjectionMatrix();
      renderer.setScissorTest(true);
      renderer.setViewport(b.left, h - b.bottom, b.width, b.height);
      renderer.setScissor(b.left, h - b.bottom, b.width, b.height);
      renderer.render(this.scene, camera);
      crowd.root.visible = false;
    });
  }
}
