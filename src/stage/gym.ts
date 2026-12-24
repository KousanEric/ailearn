// The empty school gym after lessons: a maple floor, one painted wall, afternoon sun through high windows.
import {
  AgXToneMapping,
  type Camera,
  Color,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PCFShadowMap,
  PMREMGenerator,
  PlaneGeometry,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SpotLight,
  type Texture,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { simToWorld } from './coords.ts';
import { FLOOR_TILE, blocks, maple, windowLight } from './textures.ts';

const WALL_Y = 3.4; // metres behind the figure
const PANEL = 1.25; // height of the green lower part
const HEIGHT = 8;
const WIDTH = 40;
const END_X = -13; // the wall at the left end
/** The sun shines on this much floor: from the middle to the edge, in metres. */
const SUN = { chair: { x: 0.35, half: 4.62, windows: 3 }, track: { x: 5, half: 8.4, windows: 6 } } as const;

export function setLook(renderer: WebGLRenderer): void {
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
}

/** What shiny things see around them: bright windows on the left, pale walls, a wooden floor. */
function surroundings(renderer: WebGLRenderer): Texture {
  const scene = new Scene();
  const light = (w: number, h: number, color: string, strength: number, x: number, y: number, z: number, look: Vector3): void => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(strength), side: DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(look);
    scene.add(m);
  };
  const middle = new Vector3(0, 2, 0);
  scene.background = new Color('#c3c8ca').multiplyScalar(0.62);
  light(60, 60, '#c39a63', 0.42, 0, -1.2, 0, new Vector3(0, 9, 0));
  light(40, 26, '#eef0ea', 0.62, 0, 9, 0, new Vector3(0, 0, 0));
  for (const z of [-7, -2, 3, 8]) light(3.2, 3.6, '#fff4dd', 7, -13, 5.6, z, middle);
  const maker = new PMREMGenerator(renderer);
  const texture = maker.fromScene(scene, 0.02).texture;
  maker.dispose();
  return texture;
}

/** Soft darkness where something stands on the floor: the figure seen from below, blurred. */
class FloorShade {
  readonly mesh: Mesh;
  private readonly size: readonly [number, number];
  private readonly a: WebGLRenderTarget;
  private readonly b: WebGLRenderTarget;
  private readonly eye: OrthographicCamera;
  private readonly depth = new MeshDepthMaterial();
  private readonly blur: ShaderMaterial;
  private readonly sheet = new Scene();
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(width: number, depth: number, pixels: number) {
    this.size = [width, depth];
    const h = Math.round((pixels * depth) / width);
    this.a = new WebGLRenderTarget(pixels, h);
    this.b = new WebGLRenderTarget(pixels, h);
    this.eye = new OrthographicCamera(-width / 2, width / 2, depth / 2, -depth / 2, 0, 0.75);
    this.eye.rotation.x = Math.PI / 2; // looks up from under the floor
    // The nearer to the floor, the darker.
    this.depth.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'gl_FragColor = vec4( vec3( 0.0 ), pow( 1.0 - fragCoordZ, 1.6 ) );');
    };
    this.depth.depthTest = true;
    this.blur = new ShaderMaterial({
      uniforms: { map: { value: null }, step: { value: [0, 0] } },
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader:
        'uniform sampler2D map; uniform vec2 step; varying vec2 at; void main() { float s = 0.0; float w = 0.0; for (int i = -7; i <= 7; i++) { float k = exp(-float(i * i) / 18.0); s += k * texture2D(map, at + step * float(i)).a; w += k; } gl_FragColor = vec4(0.0, 0.0, 0.0, s / w); }',
      depthTest: false,
    });
    this.sheet.add(new Mesh(new PlaneGeometry(2, 2), this.blur));
    const material = new MeshBasicMaterial({ map: this.a.texture, transparent: true, opacity: 0.62, depthWrite: false, color: '#2a1a0a', toneMapped: false });
    this.mesh = new Mesh(new PlaneGeometry(width, depth), material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.0015;
    this.mesh.scale.y = -1; // seen from below, left and right are swapped
    material.side = DoubleSide;
    this.mesh.renderOrder = 1;
  }

  /** Look at a larger piece of the floor, with the same number of pixels. */
  cover(width: number, depth: number, x: number): void {
    const [w, d] = this.size;
    this.eye.position.x = this.mesh.position.x = x;
    Object.assign(this.eye, { left: -width / 2, right: width / 2, top: depth / 2, bottom: -depth / 2 });
    this.eye.updateProjectionMatrix();
    this.mesh.scale.set(width / w, -depth / d, 1);
  }

  update(renderer: WebGLRenderer, scene: Scene, hide: readonly { visible: boolean }[]): void {
    const { a, b, blur } = this;
    const before = { target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), color: renderer.getClearColor(new Color()), background: scene.background, shadows: renderer.shadowMap.autoUpdate };
    const was = hide.map((o) => o.visible);
    for (const o of hide) o.visible = false;
    this.mesh.visible = false;
    scene.overrideMaterial = this.depth;
    scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(a);
    renderer.clear();
    renderer.render(scene, this.eye);
    scene.overrideMaterial = null;
    scene.background = before.background;
    hide.forEach((o, i) => (o.visible = was[i] as boolean));
    this.mesh.visible = true;
    for (const spread of [1, 2.2]) {
      for (const [from, to, step] of [[a, b, [spread / a.width, 0]], [b, a, [0, spread / a.height]]] as const) {
        blur.uniforms['map']!.value = from.texture;
        blur.uniforms['step']!.value = step;
        renderer.setRenderTarget(to);
        renderer.render(this.sheet, this.flat);
      }
    }
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.color, before.alpha);
    renderer.shadowMap.autoUpdate = before.shadows;
  }
}

export class Gym {
  readonly root = new Group();
  private readonly shade: FloorShade;
  private readonly fixed = new Group();
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly sun = new SpotLight('#FFE3B8', 11, 0, 0.185, 0, 0);
  private readonly close: boolean;
  private lit: keyof typeof SUN | null = null;

  constructor(renderer: WebGLRenderer, scene: Scene, detail: 'close' | 'crowd') {
    this.renderer = renderer;
    this.scene = scene;
    const close = (this.close = detail === 'close');
    scene.environment = surroundings(renderer);
    scene.environmentIntensity = 0.5;
    scene.background = new Color('#dcdcd4');

    const { color, rough } = maple(close ? 2048 : 1024);
    const deep = 16;
    for (const t of [color, rough]) t.repeat.set(WIDTH / FLOOR_TILE, deep / FLOOR_TILE);
    const floor = new Mesh(new PlaneGeometry(WIDTH, deep), new MeshStandardMaterial({ map: color, roughnessMap: rough, roughness: 0.95, envMapIntensity: 1.1 }));
    floor.rotateX(-Math.PI / 2);
    floor.position.copy(simToWorld(0, WALL_Y - deep / 2, 0));
    floor.receiveShadow = true;
    this.fixed.add(floor);
    this.lines();

    const relief = blocks(close ? 1024 : 512);
    const wall = (from: number, to: number, paint: string, roughness: number, front: number): void => {
      for (const end of [false, true]) {
        const width = end ? deep : WIDTH;
        const map = relief.clone();
        map.repeat.set(width / 1.6, (to - from) / 1.6);
        map.offset.set(0, from / 1.6);
        const mesh = new Mesh(new PlaneGeometry(width, to - from), new MeshStandardMaterial({ color: paint, roughness, bumpMap: map, bumpScale: 1.6 }));
        if (end) mesh.rotateY(Math.PI / 2);
        mesh.position.copy(end ? simToWorld(END_X + front, WALL_Y - deep / 2, (from + to) / 2) : simToWorld(0, WALL_Y - front, (from + to) / 2));
        mesh.receiveShadow = true;
        this.fixed.add(mesh);
      }
    };
    wall(PANEL, HEIGHT, '#ECEDE6', 0.9, 0);
    wall(0.1, PANEL, '#7FA08D', 0.55, 0.004);
    wall(0, 0.1, '#3b4240', 0.6, 0.012);

    // The sun is a strong lamp far away, so its rays are almost parallel. The windows are a slide in front of it.
    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.camera.near = 12;
    sun.shadow.camera.far = 36;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.006;
    sun.shadow.radius = 1.6;
    this.light('chair');
    this.root.add(this.fixed, sun, sun.target, new HemisphereLight('#eaf0f4', '#cbb08a', close ? 1.45 : 1.5));
    this.shade = close ? new FloorShade(3.4, 2.2, 340) : new FloorShade(6.4, 2.6, 384);
    this.root.add(this.shade.mesh);
    scene.add(this.root);
  }

  /** Painted lines of a basketball court. */
  private lines(): void {
    const paint = new MeshStandardMaterial({ color: '#EFECE0', roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
    const add = (g: PlaneGeometry | RingGeometry, x: number, y: number): void => {
      const m = new Mesh(g, paint);
      m.rotateX(-Math.PI / 2);
      m.position.copy(simToWorld(x, y, 0.0006));
      m.receiveShadow = true;
      this.fixed.add(m);
    };
    add(new PlaneGeometry(WIDTH, 0.05), 0, 2.35);
    add(new RingGeometry(6.7, 6.75, 160, 1), 2.6, -5.35);
  }

  /** A track is longer than the place around a chair, so more windows have to light it. */
  light(place: keyof typeof SUN): void {
    if (place === this.lit) return;
    this.lit = place;
    const { x, half, windows } = SUN[place];
    const { sun } = this;
    const size = (this.close ? 2048 : 1024) * (place === 'track' && this.close ? 1.5 : 1);
    // It always shines from the same direction: only the beam gets wider.
    sun.position.copy(simToWorld(x - 15.85, -11.5, 15.5));
    sun.target.position.copy(simToWorld(x, 0.15, 0.55));
    sun.angle = Math.atan(half / 24.67);
    sun.map?.dispose();
    sun.map = windowLight(this.close ? 1024 : 512, windows, SUN.chair.half / half);
    sun.shadow.mapSize.setScalar(size);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  /** The floor on which people are now, in metres: there they darken it where they stand. */
  cover(width: number, depth: number, x = 0): void {
    this.shade.cover(width, depth, x);
  }
  /** Call once per picture, before drawing it. */
  update(): void {
    this.shade.update(this.renderer, this.scene, [this.fixed]);
  }
  draw(camera: Camera): void {
    this.renderer.render(this.scene, camera);
  }
}
