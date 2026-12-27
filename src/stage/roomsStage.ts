// Groups of figures, each drawn into its own part of the page. All stand in the same gym:
// one group is shown at a time, so all pictures need only one floor, one wall and one sun.
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { EventId } from '../sim/events.ts';
import type { ModelInfo } from '../sim/modelInfo.ts';
import type { Bones } from './bones.ts';
import { simToWorld } from './coords.ts';
import { Crowd } from './figure.ts';
import { Gym } from './gym.ts';
import { PageViews } from './pageViews.ts';
import { LANE, Track } from './track.ts';

/** Metres from one attempt to the next, and how much the lanes are apart: someone falling backwards must not land in a neighbour. */
const LAYOUT: Record<EventId, { step: number; lanes: readonly [number, number]; high: number; middle?: number }> = {
  chair: { step: 1, lanes: [-0.35, 0.45], high: 1.76 },
  backs: { step: 1.5, lanes: [-0.35, 0.45], high: 1.95 },
  // Runners are next to each other in their own lanes. The width is what the camera sees of that from the front.
  race: { step: LANE * 0.79, lanes: [0, 0], high: 2.2 },
  duel: { step: 1.2, lanes: [-0.35, 0.45], high: 1.95 },
  // Every log points away from the viewer, so that several fit next to each other. The person stands at its far end.
  roll: { step: 1.5, lanes: [0, 0], high: 3, middle: 1.2 },
  // Somebody who is tossed half a metre high has to stay in the picture.
  toss: { step: 2.5, lanes: [0, 0], high: 2.9, middle: 1.15 },
};

export class RoomsStage {
  readonly crowds: Crowd[];
  private readonly scene = new Scene();
  private readonly page: PageViews;
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 60);
  private readonly gym: Gym;
  private readonly views: HTMLElement[];
  /** Metres that have to be visible: fewer figures are shown from closer by. */
  private readonly width: number;
  private readonly high: number;
  /** The height that the camera looks at: on a log everybody stands higher up, and in a toss somebody flies. */
  private readonly middle: number;
  private readonly racing: boolean;

  /** `look`: the camera looks at this height instead, for a picture with words above the heads. */
  constructor(canvas: HTMLCanvasElement, event: EventId, info: ModelInfo, bones: Bones, views: HTMLElement[], perView: number, look?: number) {
    this.views = views;
    const { step, lanes, high, middle = 0.74 } = LAYOUT[event];
    this.width = 0.6 + perView * step;
    this.high = high;
    this.middle = look ?? middle;
    this.racing = event === 'race';
    this.page = new PageViews(canvas);
    this.gym = new Gym(this.page.renderer, this.scene, 'crowd');
    if (this.racing) {
      const track = new Track();
      track.show(perView);
      this.scene.add(track.root);
      this.gym.light('track');
    }
    this.crowds = views.map(() => {
      const crowd = new Crowd(event, info, bones, perView);
      crowd.members.forEach((m, i) => {
        if (this.racing) m.root.position.copy(simToWorld(0, ((perView - 1) / 2 - i) * LANE, 0));
        else m.root.position.copy(simToWorld((event === 'chair' ? -0.25 : 0) + (i - (perView - 1) / 2) * step, lanes[i % 2 ? 1 : 0], 0));
      });
      crowd.root.visible = false;
      this.scene.add(crowd.root);
      return crowd;
    });
  }

  /** Where in picture `r` everybody sits, from 0 (left edge) to 1, to write something below them. Only right after render(). */
  readonly places: number[][] = [];

  render(): void {
    const { page, camera } = this;
    page.begin();
    this.views.forEach((el, r) => {
      const b = page.where(el);
      if (!b) return;
      const crowd = this.crowds[r] as Crowd;
      crowd.update();
      crowd.root.visible = true;
      // The camera goes along with the runners and moves back when one of them gets ahead.
      const metres = this.racing ? crowd.members.map((m) => m.metres) : [0];
      const x = (Math.min(...metres) + Math.max(...metres)) / 2;
      const spread = Math.max(...metres) - Math.min(...metres);
      if (this.racing) this.gym.cover(3 + spread, metres.length * LANE + 1, x);
      this.gym.update();
      const aspect = b.width / b.height;
      camera.aspect = aspect;
      // Far enough back to see the full width of the group, whatever the shape of its picture.
      const half = Math.tan((camera.fov * Math.PI) / 360);
      const distance = Math.max((this.width + 0.1) / 2 / (half * aspect), this.high / 2 / half);
      if (this.racing) {
        const far = Math.max(distance, 5) + spread * 1.1 + 0.8;
        camera.position.copy(simToWorld(x + far * 0.77, -far * 0.6, 0.8 + far * 0.22));
        camera.lookAt(simToWorld(x, 0, 0.8));
      } else {
        camera.position.copy(simToWorld(0.9, -distance - 0.6, 1.35));
        camera.lookAt(simToWorld(0, 0, this.middle));
      }
      camera.updateProjectionMatrix();
      page.draw(b, this.scene, camera);
      this.places[r] = crowd.members.map((m) => (new Vector3(0.2, 0, 0).add(m.root.position).project(camera).x + 1) / 2);
      crowd.root.visible = false;
    });
  }
}
