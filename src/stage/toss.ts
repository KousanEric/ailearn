// Toss and catch: the practice dummy, the mats and the measuring pole.
// The dummy is drawn exactly as thick as the physics uses it, padding included.
import { BoxGeometry, type BufferGeometry, CapsuleGeometry, CylinderGeometry, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { ModelInfo } from '../sim/modelInfo.ts';
import { DUMMY } from '../sim/tossModel.ts';
import { readQuat } from './coords.ts';

export type TossKind = 'canvas' | 'seam' | 'mat' | 'paint' | 'red';
/** The physics has its floor on top of the mats, so everything is drawn this much higher than the floor of the gym. */
export const MATS = 0.05; // m
/** Mats of 2 m x 1.25 m, two rows of three. */
const [LONG, WIDE] = [2, 1.25];
/** The pole stands next to the feet of the dummy: not behind it, or it would show another height from every place. */
const POLE = { x: 0.15, y: 1.62, high: 2.5, width: 0.05 } as const;

export function tossPieces(info: ModelInfo): { body: string; kind: TossKind; parts: BufferGeometry[] }[] {
  const canvas = new Map<string, BufferGeometry[]>();
  const seams = new Map<string, BufferGeometry[]>();
  const add = (to: Map<string, BufferGeometry[]>, body: string, g: BufferGeometry): void => void to.set(body, [...(to.get(body) ?? []), g]);
  for (const g of info.geoms) {
    const body = info.bodies[g.body]!.name;
    if (!body.startsWith('d_')) continue;
    const [hard = 0, half = 0] = g.size;
    const r = hard + DUMMY.padding;
    const at = new Matrix4().compose(new Vector3().fromArray(g.pos), readQuat(new Quaternion(), g.quat), new Vector3(1, 1, 1));
    // Three.js draws a capsule along y, the physics along z.
    const shape = g.shape === 'sphere' ? new SphereGeometry(r, 32, 24) : new CapsuleGeometry(r, 2 * half, 12, 32).rotateX(Math.PI / 2);
    add(canvas, body, shape.applyMatrix4(at));
    // Sewn together around the ends of the limbs, and once around the head.
    if (/^d_(thigh|shank|arm|fore)/.test(g.name)) for (const s of [-1, 1]) add(seams, body, new TorusGeometry(r + 0.0006, 0.0022, 6, 40).translate(0, 0, s * half * 0.96).applyMatrix4(at));
    if (g.name === 'd_head') add(seams, body, new TorusGeometry(r + 0.0004, 0.0022, 6, 48).applyMatrix4(at));
  }
  // A face would make it a person. Two stitched crosses only show which side is up.
  const cross = [-1, 1].flatMap((s) => [-1, 1].map((k) => new BoxGeometry(0.003, 0.034, 0.005).rotateX((k * Math.PI) / 4).translate(0.0965, 0, 0).applyMatrix4(new Matrix4().makeRotationZ(s * 0.36)).translate(0, 0, 0.045)));
  for (const c of cross) add(seams, 'd_head', c);

  const mats = [-1, 0, 1].flatMap((i) => [-0.5, 0.5].map((k) => new RoundedBoxGeometry(LONG - 0.008, WIDE - 0.008, MATS, 3, 0.016).translate(-0.2 + k * LONG, i * WIDE, -MATS / 2)));
  // Bands of half a metre, white and red in turn, and a foot to stand on.
  const band = (i: number): BufferGeometry => new BoxGeometry(POLE.width, POLE.width, 0.498).translate(POLE.x, POLE.y, 0.5 * i + 0.25);
  const bands = Array.from({ length: POLE.high / 0.5 }, (_, i) => i);
  return [
    ...[...canvas].map(([body, parts]) => ({ body, kind: 'canvas' as const, parts })),
    ...[...seams].map(([body, parts]) => ({ body, kind: 'seam' as const, parts })),
    { body: 'world', kind: 'mat', parts: mats },
    { body: 'world', kind: 'paint', parts: bands.filter((i) => i % 2 === 0).map(band) },
    { body: 'world', kind: 'red', parts: [...bands.filter((i) => i % 2 === 1).map(band), new CylinderGeometry(0.16, 0.18, 0.03, 40).rotateX(Math.PI / 2).translate(POLE.x, POLE.y, 0.015)] },
  ];
}
