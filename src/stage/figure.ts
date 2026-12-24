// Draws the physics model as a teaching skeleton on a school chair, and poses it from qpos.
// Three.js's own scene graph does the forward kinematics.
import {
  BufferAttribute,
  type BufferGeometry,
  CapsuleGeometry,
  Color,
  Curve,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHAIR, LEN, SLING_AT } from '../sim/chairModel.ts';
import type { EventId } from '../sim/events.ts';
import type { GeomInfo, JointInfo, ModelInfo } from '../sim/modelInfo.ts';
import { Band } from './band.ts';
import type { Bones } from './bones.ts';
import { makeSimSpace, readQuat } from './coords.ts';
import { type LogKind, logPieces } from './log.ts';
import { NumberCloth, canvasCloth, carpet, plywood } from './textures.ts';
import { MATS, type TossKind, tossPieces } from './toss.ts';

const BONE = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
const BRASS = new MeshStandardMaterial({ color: '#B8903F', roughness: 0.32, metalness: 1 });
const STEEL = new MeshStandardMaterial({ color: '#4A5560', roughness: 0.42, metalness: 0.35 });
const RUBBER = new MeshStandardMaterial({ color: '#24282A', roughness: 0.85 });
const PAINT = new MeshStandardMaterial({ color: '#F4F2EA', roughness: 0.6 });
const MATTRESS = new MeshStandardMaterial({ color: '#75826F', roughness: 0.78 });
const SEAM = new MeshStandardMaterial({ color: '#7A6A4C', roughness: 0.9 });
const RED = new MeshStandardMaterial({ color: '#A8432F', roughness: 0.55 });
const PLAIN = new Color('#ffffff');
const MARKED = new Color('#D8572A');
// These need a page to draw on, so they are made late.
let wood: MeshStandardMaterial | null = null;
let pile: MeshStandardMaterial | null = null;
let canvas: MeshStandardMaterial | null = null;

/** Length of the ropes: longer than any picture is high. */
const ROPE = 7;

type Kind = 'bone' | 'brass' | 'steel' | 'wood' | 'rubber' | LogKind | TossKind;
const material = (kind: Kind): MeshStandardMaterial => {
  if (kind === 'wood') return (wood ??= new MeshStandardMaterial({ map: plywood(), roughness: 0.42 }));
  if (kind === 'carpet') return (pile ??= new MeshStandardMaterial({ map: carpet(), roughness: 0.96 }));
  if (kind === 'canvas') return (canvas ??= new MeshStandardMaterial({ map: canvasCloth(), roughness: 0.95 }));
  return { bone: BONE, brass: BRASS, steel: STEEL, rubber: RUBBER, paint: PAINT, mat: MATTRESS, seam: SEAM, red: RED }[kind];
};
/** Everything that moves together and is made of the same stuff becomes one mesh. */
interface Piece {
  body: string;
  kind: Kind;
  geometry: BufferGeometry;
}

/** A pin through a joint: axis along y, with two round heads. */
function pin(x: number, y: number, z: number, half: number, r = 0.0042): BufferGeometry[] {
  const heads = [-1, 1].map((s) => new SphereGeometry(r * 1.75, 12, 8).scale(1, 0.55, 1).translate(x, y + s * half, z));
  return [new CylinderGeometry(r, r, 2 * half, 10).translate(x, y, z), ...heads];
}
class Coil extends Curve<Vector3> {
  private readonly a: Vector3;
  private readonly b: Vector3;
  private readonly turns: number;
  private readonly r: number;
  constructor(a: Vector3, b: Vector3, turns: number, r: number) {
    super();
    [this.a, this.b, this.turns, this.r] = [a, b, turns, r];
  }
  override getPoint(t: number, out = new Vector3()): Vector3 {
    const along = this.b.clone().sub(this.a).normalize();
    const u = new Vector3(0, 1, 0).cross(along).normalize();
    const v = along.clone().cross(u);
    const e = Math.min(1, 12 * Math.min(t, 1 - t));
    const w = 2 * Math.PI * this.turns * t;
    return out.lerpVectors(this.a, this.b, t).addScaledVector(u, this.r * e * Math.cos(w)).addScaledVector(v, this.r * e * Math.sin(w));
  }
}

function hardware(): Piece[] {
  const brass = (body: string, ...g: BufferGeometry[]): Piece => ({ body, kind: 'brass', geometry: join(g) });
  const spring = (side: number): BufferGeometry =>
    new TubeGeometry(new Coil(new Vector3(0.012, side * 0.0665, 0.006), new Vector3(0.012, side * 0.0565, -0.042), 9, 0.0029), 110, 0.0007, 5);
  return [
    brass('head', spring(1), spring(-1), ...[1, -1].flatMap((k) => [...pin(0.012, k * 0.064, 0.0075, 0.005, 0.002), ...pin(0.012, k * 0.053, -0.043, 0.005, 0.002)])),
    brass('pelvis', ...pin(-0.043, 0, 0.1, 0.023, 0.003)),
    ...['l', 'r'].flatMap((s) => {
      const k = s === 'l' ? 1 : -1;
      return [
        brass(`thigh_${s}`, ...pin(-0.004, 0, -LEN.thigh + 0.006, 0.0385), ...pin(-0.004, k * 0.02, -0.012, 0.038, 0.0038)),
        brass(`shank_${s}`, ...pin(0, 0, -LEN.shank + 0.002, 0.0315, 0.0036)),
        brass(`upper_arm_${s}`, ...pin(0, 0, -LEN.upperArm + 0.002, 0.029, 0.0034), ...pin(0, k * 0.002, 0.002, 0.024, 0.0034)),
      ];
    }),
  ];
}

function join(list: BufferGeometry[]): BufferGeometry {
  const same = list.map((g) => {
    const flat = g;
    for (const name of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv'].includes(name)) flat.deleteAttribute(name);
    if (!flat.index) flat.setIndex(new BufferAttribute(Uint32Array.from({ length: flat.attributes['position']!.count }, (_, i) => i), 1));
    return flat;
  });
  const merged = mergeGeometries(same);
  if (!merged) throw new Error('parts do not fit together');
  return merged;
}

/** The chair: exactly the boards and tubes the physics uses, only with rounded edges, rivets and rubber feet. */
function chair(info: ModelInfo): Piece[] {
  const out: Piece[] = [];
  const place = (g: BufferGeometry, i: GeomInfo): BufferGeometry =>
    g.applyMatrix4(new Matrix4().compose(new Vector3().fromArray(i.pos), readQuat(new Quaternion(), i.quat), new Vector3(1, 1, 1)));
  const name = (g: GeomInfo): string => info.bodies[g.body]?.name ?? '';
  for (const g of info.geoms) {
    const [a = 0, b = 0, c = 0] = g.size;
    if (/^(seat|backrest)$/.test(g.name)) {
      // The backrest ends where it meets the posts, so wood and steel do not cut into each other.
      const half = g.name === 'seat' ? b : CHAIR.legHalfWidth - CHAIR.legRadius;
      const board = new RoundedBoxGeometry(2 * a, 2 * half, 2 * c, 4, Math.min(a, b, c) * 0.92);
      const uv = board.attributes['uv'] as BufferAttribute;
      const p = board.attributes['position'] as BufferAttribute;
      // Grain runs across the chair; the thin edges show the same wood.
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getY(i) * 1.9 + 0.5, (g.name === 'seat' ? p.getX(i) : p.getZ(i)) * 1.9 + 0.3 + (a < 0.02 ? p.getX(i) : p.getZ(i)) * 3);
      out.push({ body: name(g), kind: 'wood', geometry: place(board, g) });
      // Rivets through the board into the frame.
      const heads = [-1, 1].flatMap((sy) =>
        [-1, 1].map((s) => {
          const dome = new SphereGeometry(0.0062, 12, 8);
          return g.name === 'seat' ? dome.scale(1, 1, 0.45).translate(s * (a - 0.045), sy * (b - 0.03), c) : dome.scale(0.45, 1, 1).translate(a, sy * (half - 0.02), s * (c - 0.05));
        }),
      );
      out.push({ body: name(g), kind: 'steel', geometry: place(join(heads), g) });
    } else if (/^(leg|post)_/.test(g.name)) {
      out.push({ body: name(g), kind: 'steel', geometry: place(new CapsuleGeometry(a, 2 * b, 8, 16).rotateX(Math.PI / 2), g) });
    }
  }
  // The rails under the seat. They sit inside the frame and touch nobody, so the physics does not need them.
  const z = CHAIR.seatHeight - 0.032;
  const rail = (x0: number, y0: number, x1: number, y1: number): BufferGeometry => {
    const l = Math.hypot(x1 - x0, y1 - y0);
    return new CylinderGeometry(0.0095, 0.0095, l, 12).rotateZ(Math.PI / 2).rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2, z);
  };
  const [back, front, w] = [CHAIR.seatBack + 0.02, CHAIR.seatFront - 0.05, CHAIR.legHalfWidth];
  out.push({ body: 'chair_frame', kind: 'steel', geometry: join([rail(back, w, front, w), rail(back, -w, front, -w), rail(back, w, back, -w), rail(front, w, front, -w)]) });
  const feet = [0, CHAIR.frontLegX].flatMap((x) => [w, -w].map((y) => new CylinderGeometry(0.0152, 0.0158, 0.026, 18).rotateX(Math.PI / 2).translate(x, y, 0.0131)));
  out.push({ body: 'chair_frame', kind: 'rubber', geometry: join(feet) });
  return out;
}

/** The names of everybody's body parts begin with one of these. A person alone has no prefix. */
const people = (info: ModelInfo): string[] => ['', 'a_', 'b_', 'c_'].filter((p) => info.bodies.some((b) => b.name === `${p}pelvis`));

const pieces = (info: ModelInfo, bones: Bones, close: boolean): Piece[] => [
  ...people(info).flatMap((p) => [
    ...[...bones].map(([body, geometry]) => ({ body: p + body, kind: 'bone' as const, geometry })),
    ...(close ? hardware().map((x) => ({ ...x, body: p + x.body })) : []),
  ]),
  ...(info.bodies.some((b) => b.name === 'chair') ? chair(info) : []),
  ...(info.bodies.some((b) => b.name === 'log') ? logPieces().map(({ body, kind, parts }) => ({ body, kind, geometry: join(parts) })) : []),
  ...(info.bodies.some((b) => b.name === 'd_pelvis') ? tossPieces(info).map(({ body, kind, parts }) => ({ body, kind, geometry: join(parts) })) : []),
];

/** The cloth number on the chest, 20 x 18 cm, held by four pins. It always shows the generation on screen. */
function clothShape(): BufferGeometry {
  const g = new PlaneGeometry(0.2, 0.18, 32, 24);
  const p = g.attributes['position'] as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / 0.1; // -1 to 1 across the chest
    const v = p.getY(i) / 0.09;
    // Pulled tight at the pins, slightly loose in between.
    const loose = (1 - u ** 4) * (1 - v ** 4);
    const fold = 0.0022 * Math.sin(5.2 * u + 1.7 * v) * (0.35 + 0.65 * ((1 - v) / 2)) + 0.0045 * loose;
    const a = u * 0.84; // around the ribs
    const r = 0.117 - 0.006 * v;
    const lean = v > 0 ? -0.02 * v * v : 0; // the chest gets narrower towards the collarbones
    p.setXYZ(i, -0.018 + (r + fold) * Math.cos(a) + lean, r * 1.0 * Math.sin(a) + fold * Math.sin(a), 0.262 + v * 0.088);
  }
  g.computeVertexNormals();
  return g;
}
function safetyPins(): BufferGeometry {
  const list: BufferGeometry[] = [];
  for (const u of [-0.88, 0.88])
    for (const v of [-0.86, 0.86]) {
      const a = u * 0.84;
      const r = 0.1195 - 0.006 * v;
      const x = -0.018 + r * Math.cos(a) + (v > 0 ? -0.02 * v * v : 0);
      list.push(new CapsuleGeometry(0.0011, 0.016, 4, 8).rotateX(0.35).rotateZ(a).translate(x, r * Math.sin(a), 0.262 + v * 0.088));
      list.push(new SphereGeometry(0.0026, 10, 8).translate(x, r * Math.sin(a) + 0.008, 0.262 + v * 0.088 + 0.003));
    }
  return join(list);
}

/** The joints without any visible parts. */
class Skeleton {
  readonly root = new Group();
  protected readonly nodes: Object3D[] = [];
  protected readonly info: ModelInfo;
  private readonly hips: Object3D[];
  /** Only the runners are tied together. */
  private readonly tied: { band: Band; legs: [Object3D, Object3D]; at: [Matrix4, Matrix4] } | null = null;
  private readonly turn = new Quaternion();
  private readonly q0 = new Quaternion();
  private readonly q1 = new Quaternion();

  constructor(event: EventId, info: ModelInfo) {
    this.info = info;
    makeSimSpace(this.root);
    // Descriptions stored before anybody had several joints in one place have one `joint` instead of a list.
    for (const b of info.bodies as (ModelInfo['bodies'][number] & { joint?: JointInfo | null })[]) b.joints ??= b.joint ? [b.joint] : [];
    for (const [i, body] of info.bodies.entries()) {
      const node = new Object3D();
      node.name = body.name;
      node.position.fromArray(body.pos);
      readQuat(node.quaternion, body.quat);
      this.nodes.push(node);
      (i === 0 ? this.root : (this.nodes[body.parent] ?? this.root)).add(node);
    }
    this.hips = people(info).map((p) => this.node(`${p}pelvis`));
    if (event === 'toss') {
      // Seen from the feet of the dummy and from the side: in between the two bases, and the third one looks at the viewer.
      this.root.rotateZ(-1.13);
      this.node('world').position.z = MATS;
    }
    if (event === 'race') {
      this.tied = { band: new Band(), legs: [this.node('a_shank_r'), this.node('b_shank_l')], at: [new Matrix4(), new Matrix4()] };
      this.root.add(this.tied.band.mesh);
    }
  }

  /** How far along the track they are: the middle between their hips, in metres. */
  get metres(): number {
    return this.hips.reduce((sum, h) => sum + h.position.x, 0) / this.hips.length;
  }

  protected node(name: string): Object3D {
    const node = this.nodes[this.info.bodies.findIndex((b) => b.name === name)];
    if (!node) throw new Error(`the model has no part called ${name}`);
    return node;
  }

  /** Where everybody's hips are, seen from above. */
  get places(): [number, number][] {
    return this.hips.map((h) => [h.position.x, h.position.y]);
  }
  /** The middle between their hips, above the floor, in metres. */
  get hipHeight(): number {
    return this.hips.reduce((sum, h) => sum + h.position.z, 0) / this.hips.length;
  }

  /** How fast the log turned between the last two states, rad/s: they are a thirtieth of a second apart. */
  logSpeed = 0;

  /** Show the state between two physics states; mix = 0 is `a`, mix = 1 is `b`. */
  pose(a: Float32Array, b: Float32Array, mix: number): void {
    const axis = new Vector3();
    const log = this.info.bodies.find((x) => x.name === 'log')?.joints[0];
    if (log && a !== b) this.logSpeed = ((b[log.qposAdr] ?? 0) - (a[log.qposAdr] ?? 0)) * 30;
    for (const [i, body] of this.info.bodies.entries()) {
      const node = this.nodes[i];
      const [first] = body.joints;
      if (!node || !first) continue;
      if (first.kind === 'free') {
        const at = first.qposAdr;
        node.position.set(lerp(a, b, at, mix), lerp(a, b, at + 1, mix), lerp(a, b, at + 2, mix));
        readQuat(this.q0, a, at + 3);
        readQuat(this.q1, b, at + 3);
        node.quaternion.copy(this.q0).slerp(this.q1, mix);
        continue;
      }
      readQuat(node.quaternion, body.quat);
      for (const j of body.joints) node.quaternion.multiply(this.turn.setFromAxisAngle(axis.fromArray(j.axis), lerp(a, b, j.qposAdr, mix)));
    }
    if (!this.tied) return;
    const { band, legs, at } = this.tied;
    this.root.updateMatrixWorld(true);
    legs.forEach((leg, i) => at[i]!.copy(this.root.matrixWorld).invert().multiply(leg.matrixWorld));
    band.update(at);
  }
}

/** Partners can be told apart: the first one wears a solid cloth, the second one a white cloth with a border. In a team of three, the one with the other job wears the solid cloth. */
const clothsFor = (info: ModelInfo, size?: number): { body: string; cloth: NumberCloth }[] =>
  people(info).map((p, i, all) => ({ body: `${p}chest`, cloth: new NumberCloth(all.length === 1 ? 'plain' : i === (all.length === 3 ? 2 : 0) ? 'solid' : 'border', undefined, size) }));
const clothMaterial = (cloth: NumberCloth): MeshStandardMaterial => new MeshStandardMaterial({ map: cloth.texture, roughness: 0.95, side: DoubleSide });

/** Everybody who takes part in one attempt, seen from close by. */
export class Figure extends Skeleton {
  private readonly cloths: ReturnType<typeof clothsFor>;
  constructor(event: EventId, info: ModelInfo, bones: Bones) {
    super(event, info);
    // From close by, the log is seen from its side, and everybody on it looks out of the picture.
    if (event === 'roll') this.root.rotateZ(-Math.PI / 2);
    const add = (body: string, mesh: Mesh): void => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.node(body).add(mesh);
    };
    for (const p of pieces(info, bones, true)) add(p.body, new Mesh(p.geometry, material(p.kind)));
    this.cloths = clothsFor(info);
    for (const { body, cloth } of this.cloths) {
      add(body, new Mesh(clothShape(), clothMaterial(cloth)));
      add(body, new Mesh(safetyPins(), BRASS));
    }
  }
  /** The number on the chest: the generation this figure belongs to. */
  set number(text: string) {
    for (const c of this.cloths) c.cloth.write(text);
  }
  /** Small words below the numbers: what everybody's job is. */
  set jobs(names: readonly string[]) {
    this.cloths.forEach((c, i) => c.cloth.label(names[i] ?? ''));
  }
  /** Two who are not the same: a number for each, and the one in place `solid` wears the blue cloth. */
  versus(numbers: readonly [string, string], solid: 0 | 1): void {
    this.cloths.forEach((c, i) => c.cloth.wear(i === solid ? 'solid' : 'border', numbers[i]!));
  }
}

/** Many figures drawn together: one draw call per part instead of one per part per person. */
export class Crowd {
  readonly root = new Group();
  readonly members: CrowdMember[];
  private readonly parts: { mesh: InstancedMesh; body: string }[] = [];
  private readonly shared: { cloth: NumberCloth; mesh: InstancedMesh }[] = [];

  private readonly chests: readonly string[];
  /** One rope for everybody who hangs in a sling. */
  private readonly ropes: InstancedMesh | null = null;

  /** `numbers`: a different number for everybody, or the same one, which is much cheaper to draw. */
  constructor(event: EventId, info: ModelInfo, bones: Bones, count: number, numbers: 'none' | 'own' | 'same' = 'none') {
    this.chests = people(info).map((p) => `${p}chest`);
    this.members = Array.from({ length: count }, () => new CrowdMember(event, info));
    if (numbers === 'own') for (const m of this.members) this.root.add(m.wearNumber());
    const add = (body: string, geometry: BufferGeometry, look: MeshStandardMaterial): InstancedMesh => {
      const mesh = new InstancedMesh(geometry, look, count);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      this.parts.push({ mesh, body });
      return mesh;
    };
    for (const { body, kind, geometry } of pieces(info, bones, false)) add(body, geometry, material(kind));
    if (numbers === 'same') {
      this.shared = clothsFor(info, 256).map(({ body, cloth }) => ({ cloth, mesh: add(body, clothShape(), clothMaterial(cloth)) }));
      this.mark([]);
    }
    if (event === 'race' || event === 'duel' || event === 'roll' || event === 'toss') {
      const rope = (this.ropes = new InstancedMesh(new CylinderGeometry(0.004, 0.004, ROPE, 6).translate(0, ROPE / 2, 0), STEEL, this.chests.length * count));
      rope.frustumCulled = rope.visible = false;
      this.root.add(rope);
    }
  }

  /** While they practise, a sling may carry a share of their weight. Its ropes go straight up. */
  set sling(share: number) {
    if (this.ropes) this.ropes.visible = share > 0;
  }

  /** The same number for the whole class. */
  set number(text: string) {
    for (const s of this.shared) s.cloth.write(text);
  }
  /** These members wear a coloured cloth instead of a white one. */
  mark(chosen: readonly number[]): void {
    for (const { mesh } of this.shared) {
      this.members.forEach((_, i) => mesh.setColorAt(i, chosen.includes(i) ? MARKED : PLAIN));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Call after posing the members. */
  update(): void {
    const { ropes } = this;
    this.members.forEach((s, i) => {
      s.root.updateMatrixWorld(true);
      for (const p of this.parts) p.mesh.setMatrixAt(i, s.world(p.body));
      if (ropes?.visible) this.chests.forEach((chest, who) => ropes.setMatrixAt(this.chests.length * i + who, s.above(chest)));
    });
    if (ropes?.visible) ropes.instanceMatrix.needsUpdate = true;
    for (const p of this.parts) p.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class CrowdMember extends Skeleton {
  private cloths: ReturnType<typeof clothsFor> = [];
  /** Everything else is drawn for the whole crowd at once, but every number is a different piece of cloth. */
  wearNumber(): Group {
    this.cloths = clothsFor(this.info, 256);
    for (const { body, cloth } of this.cloths) {
      const mesh = new Mesh(clothShape(), clothMaterial(cloth));
      mesh.castShadow = mesh.receiveShadow = true;
      this.node(body).add(mesh);
    }
    return this.root;
  }
  set number(text: string) {
    for (const c of this.cloths) c.cloth.write(text);
  }
  world(body: string): Matrix4 {
    return this.node(body).matrixWorld;
  }
  /** Where the rope of the sling begins: between the shoulders. */
  above(chest: string): Matrix4 {
    const at = new Vector3(0, 0, SLING_AT).applyMatrix4(this.world(chest));
    return new Matrix4().makeTranslation(at);
  }
}

function lerp(a: Float32Array, b: Float32Array, i: number, mix: number): number {
  const x = a[i] ?? 0;
  return x + ((b[i] ?? 0) - x) * mix;
}
