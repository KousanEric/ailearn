// The rooms of the league. Everybody has the same body, so one pair of figures is enough for all of them: for every
// room it takes the place of the two who fight there, and is drawn into that part of the page.
import { PerspectiveCamera, Scene } from 'three';
import { RING } from '../sim/duelModel.ts';
import type { ModelInfo } from '../sim/modelInfo.ts';
import type { Bones } from './bones.ts';
import { simToWorld } from './coords.ts';
import { Crowd } from './figure.ts';
import { Gym } from './gym.ts';
import { PageViews } from './pageViews.ts';
import { chalkRing } from './ring.ts';

export class LeagueStage {
  private readonly page: PageViews;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(26, 1, 0.1, 60);
  private readonly gym: Gym;
  /** The first of the pair wears the blue cloth, the second one the white one. */
  private readonly two: Crowd;

  constructor(canvas: HTMLCanvasElement, info: ModelInfo, bones: Bones) {
    this.page = new PageViews(canvas);
    this.gym = new Gym(this.page.renderer, this.scene, 'crowd');
    this.gym.cover(2 * RING.radius + 1, 2 * RING.radius + 1);
    this.two = new Crowd('duel', info, bones, 1, 'same');
    this.scene.add(this.two.root, chalkRing());
  }
  begin(): void {
    this.page.begin();
  }
  visible(el: HTMLElement): boolean {
    return this.page.where(el) !== null;
  }
  /** Draws one room: a moment between two states of the pair. */
  show(el: HTMLElement, from: Float32Array, to: Float32Array, mix: number): void {
    const b = this.page.where(el);
    if (!b) return;
    const { camera } = this;
    this.two.members[0]!.pose(from, to, mix);
    this.two.update();
    this.gym.update();
    camera.aspect = b.width / b.height;
    // Far enough back to see the whole ring from side to side, and a person in it from head to foot.
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const distance = Math.max((RING.radius + 0.1) / (half * camera.aspect), 1.12 / half);
    camera.position.copy(simToWorld(0, -distance - 0.5, 1.9));
    camera.lookAt(simToWorld(0, 0, 0.78));
    camera.updateProjectionMatrix();
    this.page.draw(b, this.scene, camera);
  }
}
