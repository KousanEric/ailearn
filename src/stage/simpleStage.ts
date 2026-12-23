// A plain stage for phases 0 to 2. The gym and the skeleton come in phase 3.
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from 'three';
import { simToWorld } from './coords.ts';

export class SimpleStage {
  readonly scene = new Scene();
  private readonly renderer = new WebGLRenderer({ antialias: true });
  private readonly camera = new PerspectiveCamera(30, 1, 0.1, 50);

  /** Height of the opaque strip at the bottom. The picture ends where it begins. */
  private readonly strip: () => number;
  private side = 0;

  constructor(strip: number | (() => number) = 0) {
    this.strip = typeof strip === 'number' ? () => strip : strip;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    document.body.prepend(this.renderer.domElement);
    this.scene.background = new Color('#ECEDE6');
    const floor = new Mesh(new PlaneGeometry(200, 200), new MeshStandardMaterial({ color: '#C8A06A', roughness: 0.7 }));
    floor.rotateX(-Math.PI / 2);
    floor.receiveShadow = true;
    const sun = new DirectionalLight('#FFF1D6', 2.6);
    sun.position.set(-2, 4, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
    this.scene.add(floor, sun, new HemisphereLight('#FFFFFF', '#B99C74', 1.3));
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
    this.camera.position.copy(wide ? simToWorld(1.3, -4.2, 1.05) : simToWorld(1.6, -5.3, 1.3));
    this.camera.lookAt(simToWorld(0.1, 0, wide ? 0.9 : 1.15));
    if (wide) this.camera.setViewOffset(innerWidth, height, this.side * 0.4 - innerWidth * 0.18, 0, innerWidth, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, height);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
