// Log rolling: one match of two, and the same match seen by the one of them who learns.
import type { MainModule } from '@mujoco/mujoco';
import { type Actor, type AttemptOptions, type AttemptResult, type EventSim, type How, type RewardParts, noteSeen, placeFor, toTheEnd } from './attempt.ts';
import { STEPS_PER_ACTION, TIMESTEP } from './chairModel.ts';
import { PERSON_JOINTS } from './pairBody.ts';
import { CONTROL_DT, ROLL_BRAIN, Senses, TORQUE_LIMIT, bell } from './rollAttempt.ts';
import { RollDuelJudge, type RollVerdict, type Roller } from './rollJudge.ts';
import { ROLL_MOVES, RollSim } from './rollSim.ts';

/** A sudden stop: the log loses at least half of its speed, and then the other one falls. */
export const STOP = {
  /** Slower than this, every small step would halve the speed. */
  from: 2, // rad/s
  within: 0.5, // s
  /** The other one falls at most this long after the log has lost half of its speed. */
  falls: 1, // s
} as const;
/**
 * Did the winner win with a sudden stop? `speeds`: of the log, 50 times a second until somebody lost.
 * `twists`: how hard each of the two turned the log at the same moments. Somebody who stumbles brakes the log too,
 * so it only counts if the winner has braked at least as much as the loser.
 */
export function stopped(speeds: readonly number[], twists: readonly (readonly [number, number])[], winner: 0 | 1): boolean {
  const end = speeds.length - 1;
  const [fall, stop] = [Math.round(STOP.falls / CONTROL_DT), Math.round(STOP.within / CONTROL_DT)];
  for (let from = Math.max(0, end - fall - stop); from < end; from++) {
    const [fast, way] = [Math.abs(speeds[from]!), Math.sign(speeds[from]!)];
    if (fast < STOP.from) continue;
    for (let to = Math.max(from + 1, end - fall); to <= Math.min(end, from + stop); to++) {
      if (way * speeds[to]! > fast / 2) continue;
      let [mine, theirs] = [0, 0];
      for (let i = from; i < to; i++) {
        mine -= way * twists[i]![winner];
        theirs -= way * twists[i]![1 - winner]!;
      }
      if (mine > 0 && mine >= theirs) return true;
    }
  }
  return false;
}

export interface RollMatch extends RollVerdict {
  seed: number;
  /** null for a draw. */
  how: How | null;
  physicsSteps: number;
  steps: [number, number];
  /** How often the log changed its direction, and its highest speed. */
  turns: number;
  fastest: number;
  maxDepth: number;
  /** 30 fps states of everything, only when recording, and the speed of the log at the same moments. */
  frames: Float32Array[];
  speeds: number[];
}
/** Two people on the same log. A stands in place 0. */
export class RollDuels {
  readonly sim: RollSim;
  readonly senses: Senses;
  readonly last = [new Float64Array(ROLL_MOVES), new Float64Array(ROLL_MOVES)];

  constructor(mj: MainModule) {
    this.sim = new RollSim(mj, [0, 1]);
    this.senses = new Senses(this.sim);
  }

  /** The whole match at once, see `play`. */
  match(actors: readonly [Actor, Actor], seed: number, options?: Parameters<RollDuels['play']>[2]): RollMatch {
    return toTheEnd(this.play(actors, seed, options));
  }
  /**
   * A little at a time: with `record`, it gives every picture (30 a second) as soon as it is calculated, and the result at
   * the end. `limit`: a draw after so many seconds. `moment` is called after every fiftieth of a second, and when it is over.
   */
  *play(actors: readonly [Actor, Actor], seed: number, { limit, record = false, moment }: { limit?: number; record?: boolean; moment?: () => void } = {}): Generator<Float32Array, RollMatch, void> {
    const { sim, senses, last } = this;
    const before = sim.totalSteps;
    sim.reset(seed);
    senses.begin();
    const judge = new RollDuelJudge(limit);
    const people = senses.people as readonly [Roller, Roller];
    const speeds: number[] = record ? [sim.speed] : [];
    for (const l of last) l.fill(0);
    let [steps, fastest, maxDepth, going] = [0, 0, 0, true];
    const path: { speeds: number[]; twists: [number, number][] } = { speeds: [], twists: [] };
    if (record) yield sim.qposCopy();
    while (going) {
      // Both look before either of them moves.
      if (steps % STEPS_PER_ACTION === 0) {
        senses.feel();
        const seen = last.map((l, w) => senses.look(w, l, 0));
        actors.forEach((actor, w) => {
          const a = actor.act(seen[w]!);
          for (let k = 0; k < ROLL_MOVES; k++) last[w]![k] = a[k]!;
          sim.move(w, a);
        });
      }
      sim.stepOnce();
      senses.measure();
      steps++;
      going = judge.step(people, senses.log);
      fastest = Math.max(fastest, Math.abs(senses.log.speed));
      maxDepth = Math.max(maxDepth, senses.log.depth);
      const whole = steps % STEPS_PER_ACTION === 0;
      // From the first loss on, only the time for a draw is still running.
      if (whole && !judge.watch[0].lost && !judge.watch[1].lost) {
        path.speeds.push(senses.log.speed);
        path.twists.push([senses.twist(0), senses.twist(1)]);
      }
      if (record && Math.floor(steps * TIMESTEP * 30) > Math.floor((steps - 1) * TIMESTEP * 30)) {
        speeds.push(sim.speed);
        yield sim.qposCopy();
        senses.wake(); // in the meantime, a match on another log may have needed more memory
      }
      if (whole || !going) moment?.();
    }
    const verdict = judge.verdict!;
    const how = verdict.winner === null ? null : stopped(path.speeds, path.twists, verdict.winner) ? 'stopped' : 'alone';
    return { ...verdict, seed, how, physicsSteps: sim.totalSteps - before, steps: [judge.watch[0].steps, judge.watch[1].steps], turns: judge.turns, fastest, maxDepth, frames: [], speeds };
  }
}

export type RollDuelWeights = Record<'win' | 'draw' | 'upright' | 'top' | 'jerk' | 'effort', number>;

/** A match seen by one of the two: the one who learns. The other one is `opponent` and learns nothing from it. */
export class RollDuelAttempts implements EventSim {
  readonly people = 1;
  readonly brain = ROLL_BRAIN;
  readonly duels: RollDuels;

  constructor(mj: MainModule) {
    this.duels = new RollDuels(mj);
  }
  get sim(): RollSim {
    return this.duels.sim;
  }

  run([actor]: readonly Actor[], seed: number, opt: AttemptOptions): AttemptResult {
    const { opponent } = opt;
    if (!actor || !opponent) throw new Error('a match needs two people');
    const { sim, senses, last } = this.duels;
    const w = opt.weights as RollDuelWeights;
    const me = placeFor(seed);
    const before = new Float64Array(ROLL_MOVES);
    const parts = { win: 0, draw: 0, upright: 0, top: 0, jerk: 0, effort: 0 } satisfies RewardParts;
    const total = (): number => parts.win + parts.draw + parts.upright + parts.top + parts.jerk + parts.effort;
    let [scored, waiting] = [0, false];
    // What a movement was worth is known only when the next one begins, or when the match is over.
    const settle = (): void => {
      if (waiting) for (const x of opt.witnesses ?? []) x.reward(total() - scored);
      scored = total();
      waiting = false;
    };
    const learner: Actor = {
      act: (obs) => {
        settle();
        if (opt.obsStats) noteSeen(opt.obsStats, obs);
        waiting = true;
        return actor.act(obs);
      },
    };
    const moment = (): void => {
      const { xmat, com, force } = senses;
      parts.upright += w.upright * bell((1 - xmat[9 * sim.chest[me]! + 8]!) / 0.1) * CONTROL_DT;
      parts.top += w.top * bell(com[3 * sim.pelvis[me]!]! / 0.08) * CONTROL_DT;
      let [jerk, effort] = [0, 0];
      const moves = last[me]!;
      for (let k = 0; k < ROLL_MOVES; k++) {
        jerk += (moves[k]! - before[k]!) ** 2;
        before[k] = moves[k]!;
      }
      const from = me * PERSON_JOINTS.length;
      for (let j = 0; j < PERSON_JOINTS.length; j++) effort += (force[from + j]! / TORQUE_LIMIT[j]!) ** 2;
      parts.jerk -= (w.jerk * jerk * CONTROL_DT) / ROLL_MOVES;
      parts.effort -= (w.effort * effort * CONTROL_DT) / PERSON_JOINTS.length;
    };
    const m = this.duels.match(me === 0 ? [learner, opponent] : [opponent, learner], seed, { limit: opt.matchTime, record: opt.record, moment });
    const won = m.winner === me;
    const draw = m.winner === null;
    if (!m.void) {
      if (draw) parts.draw -= w.draw;
      else parts.win += won ? w.win : -w.win;
    }
    settle();
    for (const x of opt.witnesses ?? []) x.end(senses.look(me, last[me]!, 0), m.void === null);
    return {
      seed,
      score: total(),
      parts,
      seconds: won ? 1 : draw ? 0.5 : 0,
      success: won,
      failed: m.void ?? m.losses[me],
      duration: m.seconds,
      physicsSteps: m.physicsSteps,
      maxOverlap: m.maxDepth,
      pushes: [],
      match: { place: me, how: m.how, other: m.losses[1 - me] ?? null },
      facts: { place: me, void: m.void ? 1 : 0, steps: m.steps[me], turns: m.turns, fastest: m.fastest, still: m.still ? 1 : 0, bothOut: draw && m.losses[me] ? 1 : 0 },
      frames: m.frames,
    };
  }
}
