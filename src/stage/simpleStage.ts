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

  /** Height of an opaque panel at the bottom that the picture should not hide behind. */
  private readonly panel: number;

  constructor(panel = 0) {
    this.panel = panel;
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

  /** The figure stands in the right half on wide screens, leaving the left wall for text. */
  private resize(): void {
    const height = innerHeight - this.panel;
    const wide = innerWidth > innerHeight;
    this.camera.aspect = innerWidth / height;
    this.camera.position.copy(simToWorld(1.3, wide ? -4.2 : -6.5, 1.05));
    this.camera.lookAt(simToWorld(0.1, 0, 0.68));
    if (wide) this.camera.setViewOffset(innerWidth, height, -innerWidth * 0.18, 0, innerWidth, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, height);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
