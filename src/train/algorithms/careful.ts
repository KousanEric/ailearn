// TD3, twin delayed deep deterministic policy gradient (Fujimoto and others, 2018): the careful one.
// It has a notebook and two coaches like SAC. Three things are different:
//   - It has one best movement for every situation, and only shakes a little while practising.
//     There is no extra credit for trying different things.
//   - The coaches study twice before any habit is changed.
//   - When a coach looks ahead, the next movement is blurred a little, so that a lucky spike in the coach's
//     opinion is not mistaken for a good movement.
import { Rng, fillNoise, mixSeed, tanh } from '../../sim/det.ts';
import { ACT_SIZE, OBS_SIZE } from '../../sim/policy.ts';
import { type Explore, MOVES } from '../explore.ts';
import { type AdamState, Net, adamState, adamStep, clearDesk } from '../nn.ts';
import { COACH, MOMENTS, type Notebook, PAGES, RANDOM_START, anyPage, follow, newNotebook, writeDown } from './book.ts';
import { ACTOR, type Algorithm, GAMMA, type Mind, newMind, normalise, noteWhatWasSeen, practiceSeed, randomWeights } from './common.ts';

const IN = OBS_SIZE + MOVES;
const BATCH = 64;
const RATE = 3e-4;
/** Shaking while practising. */
const SHAKE = 0.1;
/** Blur of the next movement, and its limit. */
const BLUR = 0.2;
const BLUR_MAX = 0.5;
/** The coaches study this often for every change of a habit. */
const PATIENCE = 2;

interface CarefulMind extends Mind {
  notebook: Notebook;
  moments: number;
  beginner: boolean;
  studied: number;
  actor: Float64Array;
  actorAdam: AdamState;
  calmActor: Float64Array;
  coaches: [Float64Array, Float64Array];
  coachAdams: [AdamState, AdamState];
  calmCoaches: [Float64Array, Float64Array];
}

function study(mind: CarefulMind, steps: number, rng: Rng): void {
  const n = BATCH;
  const { notebook: book, norm } = mind;
  const actor = new Net(ACTOR, 'tanh', mind.actor);
  const calmActor = new Net(ACTOR, 'tanh', mind.calmActor);
  const [c1, c2] = mind.coaches.map((p) => new Net(COACH, 'relu', p)) as [Net, Net];
  const [calm1, calm2] = mind.calmCoaches.map((p) => new Net(COACH, 'relu', p)) as [Net, Net];
  const rows = new Uint32Array(n);
  const x = new Float64Array(n * OBS_SIZE);
  const x2 = new Float64Array(n * OBS_SIZE);
  const xa = new Float64Array(n * IN);
  const blur = new Float64Array(n * MOVES);
  const wanted = new Float64Array(n);
  const d = new Float64Array(n);
  const dOut = new Float64Array(n * ACT_SIZE);
  /** Rows of "situation + movement" for the coaches. */
  const fill = (from: Float64Array, move: (b: number, k: number) => number): void => {
    for (let b = 0; b < n; b++) {
      for (let k = 0; k < OBS_SIZE; k++) xa[b * IN + k] = from[b * OBS_SIZE + k]!;
      for (let k = 0; k < MOVES; k++) xa[b * IN + OBS_SIZE + k] = move(b, k);
    }
  };
  for (let s = 0; s < steps; s++) {
    for (let b = 0; b < n; b++) {
      const i = (rows[b] = anyPage(book, rng));
      normalise(book.obs, i, norm, x, b);
      normalise(book.obs, (i + 1) % book.marks.length, norm, x2, b);
    }
    fillNoise(blur, rng);
    const next = calmActor.forward(x2, n);
    fill(x2, (b, k) => {
      const e = Math.max(-BLUR_MAX, Math.min(BLUR_MAX, BLUR * blur[b * MOVES + k]!));
      return Math.max(-1, Math.min(1, tanh(next[b * ACT_SIZE + k]!) + e));
    });
    const q1 = calm1.forward(xa, n);
    const q2 = calm2.forward(xa, n);
    for (let b = 0; b < n; b++) {
      const i = rows[b]!;
      wanted[b] = book.rewards[i]! + (book.marks[i] === 1 ? 0 : GAMMA * Math.min(q1[b]!, q2[b]!)); // believe the stricter coach
    }
    fill(x, (b, k) => book.actions[rows[b]! * MOVES + k]!);
    for (const [c, coach] of [c1, c2].entries()) {
      const q = coach.forward(xa, n);
      for (let b = 0; b < n; b++) d[b] = (q[b]! - wanted[b]!) / n;
      coach.backward(d, n);
      adamStep(coach.params, coach.grads, mind.coachAdams[c]!, RATE);
    }
    if (++mind.studied % PATIENCE) continue;
    // Move towards whatever the first coach likes better.
    const out = actor.forward(x, n);
    fill(x, (b, k) => tanh(out[b * ACT_SIZE + k]!));
    c1.forward(xa, n);
    d.fill(-1 / n);
    const like = c1.backward(d, n, true);
    dOut.fill(0);
    for (let b = 0; b < n; b++) {
      for (let k = 0; k < MOVES; k++) {
        const a = xa[b * IN + OBS_SIZE + k]!;
        dOut[b * ACT_SIZE + k] = like[b * IN + OBS_SIZE + k]! * (1 - a * a);
      }
    }
    actor.backward(dOut, n);
    adamStep(mind.actor, actor.grads, mind.actorAdam, RATE);
    follow(calm1.params, c1.params);
    follow(calm2.params, c2.params);
    follow(calmActor.params, actor.params);
  }
}

export const TD3: Algorithm = {
  id: 'td3',
  start(runSeed) {
    const mind = newMind(runSeed);
    const coach = (k: number): Float64Array => randomWeights(new Rng(mixSeed(runSeed, k, 6)), COACH, 0.1);
    const coaches: [Float64Array, Float64Array] = [coach(1), coach(2)];
    return {
      ...mind,
      notebook: newNotebook(PAGES),
      moments: 0,
      beginner: true,
      studied: 0,
      actor: Float64Array.from(mind.params),
      actorAdam: adamState(mind.params.length),
      calmActor: Float64Array.from(mind.params),
      coaches,
      coachAdams: [adamState(coaches[0].length), adamState(coaches[1].length)],
      calmCoaches: [Float64Array.from(coaches[0]), Float64Array.from(coaches[1])],
    } satisfies CarefulMind;
  },
  plan(m, runSeed, task) {
    const mind = m as CarefulMind;
    const how: Explore = mind.beginner && mind.moments < RANDOM_START ? { kind: 'random' } : { kind: 'noise', sigma: new Array<number>(MOVES).fill(SHAKE) };
    const seeds = Array.from({ length: MOMENTS }, (_, i) => practiceSeed(runSeed, mind.round, i));
    return [{ ...task, params: mind.params, norm: mind.norm, kind: { explore: { how, noiseSeed: mixSeed(runSeed, mind.round, 2), seeds, moments: MOMENTS } } }];
  },
  graduate(m) {
    Object.assign(m as CarefulMind, { notebook: newNotebook(PAGES), moments: 0, beginner: false });
  },
  learn(m, runSeed, results) {
    const mind = m as CarefulMind;
    let fresh = 0;
    for (const t of results.flatMap((r) => r.traces)) {
      writeDown(mind.notebook, t);
      fresh += t.rewards.length;
    }
    mind.moments += fresh;
    noteWhatWasSeen(mind, results);
    if (mind.moments >= RANDOM_START) {
      clearDesk();
      study(mind, fresh, new Rng(mixSeed(runSeed, mind.round, 5)));
    }
    mind.params = Float32Array.from(mind.actor);
    mind.round++;
  },
};
