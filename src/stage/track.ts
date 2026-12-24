// The race track: coloured tape on the gym floor, as it is on a sports day. One lane for every pair on screen.
import { Group, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { RACE_RULES } from '../sim/raceJudge.ts';
import { simToWorld } from './coords.ts';
import { metreMarks } from './textures.ts';

export const LANE = 2 * RACE_RULES.halfLane;
const LENGTH = 10;
/** The tape goes on behind both lines, because runners do not stop dead. */
const BEFORE = 1.6;
const AFTER = 2.4;
const TAPE = 0.05;

const tape = (color: string, layer: number): MeshStandardMaterial =>
  new MeshStandardMaterial({ color, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 - layer });

export class Track {
  readonly root = new Group();
  private readonly lines = tape('#1F4E79', 0);
  private readonly ends = tape('#D8572A', 1);
  private readonly ticks = tape('#1F4E79', 1);
  private readonly numbers = new MeshStandardMaterial({ map: metreMarks(LENGTH), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 });
  private shown = 0;

  /** The lanes lie next to each other, the same number on both sides of y = 0. `marks`: start, finish and metres. */
  show(lanes: number, marks = true): void {
    const wanted = marks ? lanes : -lanes;
    if (wanted === this.shown) return;
    this.shown = wanted;
    for (const m of this.root.children as Mesh<PlaneGeometry>[]) m.geometry.dispose();
    this.root.clear();
    const near = (-lanes * LANE) / 2;
    const add = (width: number, depth: number, x: number, y: number, look: MeshStandardMaterial): void => {
      const m = new Mesh(new PlaneGeometry(width, depth), look);
      m.rotateX(-Math.PI / 2);
      m.position.copy(simToWorld(x, y, 0.0008));
      m.receiveShadow = true;
      this.root.add(m);
    };
    for (let i = 0; i <= lanes; i++) {
      const y = near + i * LANE;
      add(LENGTH + BEFORE + AFTER, TAPE, (LENGTH + AFTER - BEFORE) / 2, y, this.lines);
      for (let x = 1; marks && x < LENGTH; x++) add(0.03, 0.16, x, y, this.ticks);
    }
    if (!marks) return;
    for (const x of [0, LENGTH]) add(0.07, lanes * LANE + TAPE, x, 0, this.ends);
    // Metres from the start, painted in front of the nearest lane.
    // Stretched away from the viewer, like writing on a road.
    add(LENGTH + 1, 0.6, LENGTH / 2, near - 0.42, this.numbers);
  }
}
