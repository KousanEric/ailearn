// The log for log rolling: carpet around it, one white line of paint along it, steel bearings at both ends, mats below.
// Without the line nobody could see that it turns. The log is drawn exactly as thick and as long as the physics uses it.
import { BoxGeometry, type BufferGeometry, CapsuleGeometry, CylinderGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { LOG, MAT } from '../sim/rollModel.ts';

export type LogKind = 'carpet' | 'paint' | 'steel' | 'mat';
const straight = LOG.length - 2 * LOG.radius;
/** The axle ends here, and here the bearings are. */
const AXLE = LOG.length / 2 + 0.16;
const BEARING = LOG.length / 2 + 0.08;
/** At the start the line is on the side that the viewer sees, not on top under the feet. */
const LINE = (55 * Math.PI) / 180;
/** Mats of 2 m x 1.25 m, two rows of three. */
const [LONG, WIDE] = [2, 1.25];

/** `body`: 'log' turns, 'world' stands still. */
export function logPieces(): { body: string; kind: LogKind; parts: BufferGeometry[] }[] {
  const stands = [-1, 1].flatMap((s) => {
    const y = s * BEARING;
    const leg = (lean: number): BufferGeometry => {
      const l = Math.hypot(0.2, LOG.height - 0.03);
      return new BoxGeometry(0.035, 0.05, l).rotateY(lean * Math.atan2(0.2, LOG.height - 0.03)).translate(lean * -0.1, y, (LOG.height + 0.03) / 2);
    };
    return [new CylinderGeometry(0.055, 0.055, 0.06, 32).translate(0, y, LOG.height), leg(1), leg(-1), new BoxGeometry(0.5, 0.09, 0.02).translate(0, y, MAT + 0.01)];
  });
  const mats = [-1, 0, 1].flatMap((i) => [-0.5, 0.5].map((k) => new RoundedBoxGeometry(WIDE - 0.008, LONG - 0.008, MAT, 3, 0.018).translate(k * WIDE, i * LONG, MAT / 2)));
  return [
    { body: 'log', kind: 'carpet', parts: [new CapsuleGeometry(LOG.radius, straight, 24, 72)] },
    { body: 'log', kind: 'paint', parts: [new BoxGeometry(0.035, straight, 0.004).translate(0, 0, LOG.radius).rotateY(LINE)] },
    { body: 'log', kind: 'steel', parts: [new CylinderGeometry(0.03, 0.03, 2 * AXLE, 24)] },
    { body: 'world', kind: 'steel', parts: stands },
    { body: 'world', kind: 'mat', parts: mats },
  ];
}
