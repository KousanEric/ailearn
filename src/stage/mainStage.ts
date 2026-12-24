// One figure in the gym, seen from close by. Only draws; never influences the training.
import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { type Bones, loadBones } from './bones.ts';
import { simToWorld } from './coords.ts';
import { Gym, setLook } from './gym.ts';

export class MainStage {
  readonly scene = new Scene();
  readonly bones: Promise<Bones> = loadBones('close');
  private readonly renderer = new WebGLRenderer({ antialias: true });
  private readonly camera = new PerspectiveCamera(30, 1, 0.1, 60);
  private readonly gym: Gym;

  /** Height of the opaque strip at the bottom. The picture ends where it begins. */
  private readonly strip: () => number;
  private side = 0;
  /** ?still: only one picture every ten seconds, for screenshots on computers that draw without a graphics chip. */
  private readonly wait = new URLSearchParams(location.search).has('still') && !location.pathname.includes('look') ? 10000 : 0;
  private drawn = -Infinity;

  constructor(strip: number | (() => number) = 0) {
    this.strip = typeof strip === 'number' ? () => strip : strip;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    setLook(this.renderer);
    document.body.prepend(this.renderer.domElement);
    this.gym = new Gym(this.renderer, this.scene, 'close');
    addEventListener('resize', () => this.resize());
    this.resize();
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
  private resize(): void {
    const height = innerHeight - this.strip();
    const wide = innerWidth > innerHeight;
    this.camera.aspect = innerWidth / height;
    this.camera.position.copy(wide ? simToWorld(2.65, -3.55, 0.98) : simToWorld(3.0, -4.45, 1.2));
    this.camera.lookAt(simToWorld(0.12, 0, wide ? 0.8 : 1.12));
    if (wide) this.camera.setViewOffset(innerWidth, height, this.side * 0.4 - innerWidth * 0.18, 0, innerWidth, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, height);
  }

  /** For looking around while working on the pictures. */
  look(from: readonly [number, number, number], at: readonly [number, number, number]): void {
    this.camera.clearViewOffset();
    this.camera.position.copy(simToWorld(...from));
    this.camera.lookAt(simToWorld(...at));
  }

  render(): void {
    if (performance.now() - this.drawn < this.wait) return;
    this.gym.update();
    this.gym.draw(this.camera);
    this.drawn = performance.now();
  }
}
