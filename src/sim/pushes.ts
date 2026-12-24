// Level 3: a finger pokes the chest twice while the chair is held.
import { TIMESTEP } from './chairModel.ts';
import { Rng, mixSeed } from './det.ts';
import { PUSH } from './judge.ts';

const STEPS = Math.round(PUSH.seconds / TIMESTEP);

/** The same start always gets the same pushes. */
export class Pushes {
  /** `at`: physics steps of holding. `force`: newtons, plus is forwards. */
  readonly planned: readonly { at: number; force: number }[];
  /** What really happened. `at`: seconds into the attempt. */
  readonly given: { at: number; force: number }[] = [];
  private left = 0;
  private force = 0;

  constructor(seed: number) {
    const rng = new Rng(mixSeed(seed, 7));
    this.planned = PUSH.windows.map(([from, to]) => {
      const at = Math.round(rng.range(from, to) / TIMESTEP);
      const force = rng.range(PUSH.force[0], PUSH.force[1]);
      return { at, force: rng.uniform() < 0.5 ? -force : force };
    });
  }

  /** The force for the coming physics step. Call once per step. */
  next(holding: number, seconds: number): number {
    const due = this.left ? undefined : this.planned.find((p) => p.at === holding);
    if (due) {
      this.left = STEPS;
      this.force = due.force;
      this.given.push({ at: seconds, force: due.force });
    }
    return this.left && this.left-- ? this.force : 0;
  }
}
