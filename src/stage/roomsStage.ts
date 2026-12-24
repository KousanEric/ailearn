// Five groups of figures, each drawn into its own part of the page. All stand in the same gym:
// one group is shown at a time, so five pictures need only one floor, one wall and one sun.
import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { ModelInfo } from '../sim/modelInfo.ts';
import type { Bones } from './bones.ts';
import { simToWorld } from './coords.ts';
import { Crowd } from './figure.ts';
import { Gym, setLook } from './gym.ts';

/** Width of the floor for a full room of five, in metres. */
const WIDTH = 5.6;

export class RoomsStage {
  readonly crowds: Crowd[];
  private readonly scene = new Scene();
  private readonly renderer: WebGLRenderer;
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 60);
  private readonly gym: Gym;
  private readonly views: HTMLElement[];
  /** Metres that have to be visible: fewer figures are shown from closer by. */
  private readonly width: number;

  constructor(canvas: HTMLCanvasElement, info: ModelInfo, bones: Bones, views: HTMLElement[], perRoom: number) {
    this.views = views;
    this.width = Math.min(WIDTH, 1 + perRoom);
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    // Kept cheap on purpose: this page usually runs next to the training it shows.
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
    setLook(this.renderer);
    this.gym = new Gym(this.renderer, this.scene, 'crowd');
    this.crowds = views.map(() => {
      const crowd = new Crowd(info, bones, perRoom);
      crowd.members.forEach((m, i) => {
        // Alternate lanes, so someone falling backwards does not land in a neighbour.
        const step = (WIDTH - 0.6) / perRoom;
        m.root.position.copy(simToWorld(-0.25 + (i - (perRoom - 1) / 2) * step, i % 2 ? 0.45 : -0.35, 0));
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
      const distance = Math.max((this.width + 0.1) / 2 / (half * aspect), 0.88 / half);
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
