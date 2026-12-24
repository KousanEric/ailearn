// SAC, soft actor-critic (Haarnoja and others, 2018): the one with a notebook.
// Every moment ever lived is written down and studied again and again. Two coaches score every possible
// movement and only the stricter one is believed. There is extra credit for keeping movements varied,
// so it does not settle on one habit too early.
import { Rng, exp, fillNoise, ln, mixSeed, tanh } from '../../sim/det.ts';
import { ACT_SIZE, HIDDEN, OBS_SIZE, PARAM_COUNT } from '../../sim/policy.ts';
import { type Explore, LOG_SIGMA_MAX, LOG_SIGMA_MIN, MOVES, limitLogSigma } from '../explore.ts';
import { type AdamState, Net, adamState, adamStep, clearDesk } from '../nn.ts';
import { COACH, MOMENTS, type Notebook, PAGES, RANDOM_START, anyPage, follow, newNotebook, writeDown } from './book.ts';
import { type Algorithm, GAMMA, type Mind, newMind, normalise, noteWhatWasSeen, practiceSeed, randomWeights } from './common.ts';

const IN = OBS_SIZE + MOVES;
/** The brain has 6 more outputs: how much to vary every movement. Tests do not use them. */
const ACTOR = [OBS_SIZE, HIDDEN, HIDDEN, ACT_SIZE + MOVES] as const;

const WIDTH = ACT_SIZE + MOVES;

export const STUDY = { batch: 64, perMoment: 1 }; // how many old moments per study step, and steps per new moment
const RATE = 3e-4;
const FIRST_ALPHA = 0.1; // what variety is worth at the beginning; adjusted by itself
const WANTED_VARIETY = -MOVES;

export interface SacMind extends Mind {
  notebook: Notebook;
  moments: number;
  /** Starts by moving at random. Not after a level it has learned: then it already has something to build on. */
  beginner: boolean;
  studied: number;
  actor: Float64Array;
  actorAdam: AdamState;
  coaches: [Float64Array, Float64Array];
  coachAdams: [AdamState, AdamState];
  calmCoaches: [Float64Array, Float64Array];
  logAlpha: Float64Array;
  alphaAdam: AdamState;
}

/** One study session. Networks are only views of the numbers in `mind`. */
export class Study {
  private readonly mind: SacMind;
  private readonly actor: Net;
  private readonly coaches: Net[];
  private readonly calm: Net[];
  private readonly n = STUDY.batch;
  private readonly x = new Float64Array(this.n * OBS_SIZE);
  private readonly x2 = new Float64Array(this.n * OBS_SIZE);
  private readonly xa = new Float64Array(this.n * IN);
  private readonly noise = new Float64Array(this.n * MOVES);
  private readonly wanted = new Float64Array(this.n);
  private readonly d = new Float64Array(this.n);
  private readonly rows = new Uint32Array(this.n);
  private readonly books: Notebook[] = [];
  private readonly dGrad = new Float64Array(1);

  constructor(mind: SacMind) {
    this.mind = mind;
    this.actor = new Net(ACTOR, 'tanh', mind.actor);
    this.coaches = mind.coaches.map((p) => new Net(COACH, 'relu', p));
    this.calm = mind.calmCoaches.map((p) => new Net(COACH, 'relu', p));
  }

  /** `bookOf` says which notebook row b of the portion comes from. */
  step(rng: Rng, bookOf: (b: number) => Notebook = () => this.mind.notebook): void {
    const { mind, n, x, x2, xa, rows, books, wanted, d } = this;
    const { norm } = mind;
    for (let b = 0; b < n; b++) {
      const book = (books[b] = bookOf(b));
      const i = anyPage(book, rng);
      rows[b] = i;
      normalise(book.obs, i, norm, x, b);
      normalise(book.obs, (i + 1) % book.marks.length, norm, x2, b);
    }
    // What should the coaches have said? The score of the movement, plus what a calm coach expects next.
    fillNoise(this.noise, rng);
    const variety = this.move(x2, xa);
    const q1 = this.calm[0]!.forward(xa, n);
    const q2 = this.calm[1]!.forward(xa, n);
    const alpha = exp(mind.logAlpha[0]!);
    for (let b = 0; b < n; b++) {
      const book = books[b]!;
      const i = rows[b]!;
      const future = Math.min(q1[b]!, q2[b]!) - alpha * variety[b]!; // believe the stricter coach
      wanted[b] = book.rewards[i]! + (book.marks[i] === 1 ? 0 : GAMMA * future);
    }
    for (let b = 0; b < n; b++) {
      for (let k = 0; k < OBS_SIZE; k++) xa[b * IN + k] = x[b * OBS_SIZE + k]!;
      for (let k = 0; k < MOVES; k++) xa[b * IN + OBS_SIZE + k] = books[b]!.actions[rows[b]! * MOVES + k]!;
    }
    for (const [c, coach] of this.coaches.entries()) {
      const q = coach.forward(xa, n);
      for (let b = 0; b < n; b++) d[b] = (q[b]! - wanted[b]!) / n;
      coach.backward(d, n);
      adamStep(coach.params, coach.grads, mind.coachAdams[c]!, RATE);
    }
    mind.studied++;
    this.improve(rng);
    for (const [c, calm] of this.calm.entries()) follow(calm.params, this.coaches[c]!.params);
  }

  private readonly variety = new Float64Array(this.n);
  /** Rows of "situation + varied movement" for the coaches. Returns how predictable every movement was. */
  private move(x: Float64Array, to: Float64Array): Float64Array {
    const { n, noise, variety } = this;
    const out = this.actor.forward(x, n);
    variety.fill(0);
    for (let b = 0; b < n; b++) {
      for (let k = 0; k < OBS_SIZE; k++) to[b * IN + k] = x[b * OBS_SIZE + k]!;
      for (let k = 0; k < MOVES; k++) {
        const e = noise[b * MOVES + k]!;
        const logSigma = limitLogSigma(out[b * WIDTH + ACT_SIZE + k]!);
        const a = tanh(out[b * WIDTH + k]! + exp(logSigma) * e);
        variety[b]! -= 0.5 * e * e + logSigma + 0.9189385332046727 + ln(1 - a * a + 1e-6);
        to[b * IN + OBS_SIZE + k] = a;
      }
    }
    return variety;
  }

  /** Move towards whatever the stricter coach likes better, weighed against variety. */
  private improve(rng: Rng): void {
    const { n, xa, d, actor, mind, noise } = this;
    fillNoise(noise, rng);
    const variety = this.move(this.x, xa);
    const out = actor.latest;
    const [c1, c2] = this.coaches as [Net, Net];
    const q1 = Float64Array.from(c1.forward(xa, n).subarray(0, n));
    const q2 = c2.forward(xa, n);
    for (let b = 0; b < n; b++) d[b] = q1[b]! <= q2[b]! ? -1 / n : 0;
    const d2 = Float64Array.from(d, (v) => (v === 0 ? -1 / n : 0));
    const like1 = Float64Array.from(c1.backward(d, n, true).subarray(0, n * IN));
    const like2 = c2.backward(d2, n, true);
    const alpha = exp(mind.logAlpha[0]!);
    const dOut = new Float64Array(n * WIDTH);
    let sum = 0;
    for (let b = 0; b < n; b++) {
      sum += variety[b]!;
      for (let k = 0; k < MOVES; k++) {
        const at = b * IN + OBS_SIZE + k;
        const a = xa[at]!;
        const slope = 1 - a * a;
        const toRaw = (like1[at]! + like2[at]!) * slope + (alpha / n) * 2 * a * (slope / (slope + 1e-6));
        const rawSigma = out[b * WIDTH + ACT_SIZE + k]!;
        const t = tanh(rawSigma);
        const sigma = exp(limitLogSigma(rawSigma));
        dOut[b * WIDTH + k] = toRaw;
        dOut[b * WIDTH + ACT_SIZE + k] = (toRaw * sigma * noise[b * MOVES + k]! - alpha / n) * 0.5 * (LOG_SIGMA_MAX - LOG_SIGMA_MIN) * (1 - t * t);
      }
    }
    actor.backward(dOut, n);
    adamStep(mind.actor, actor.grads, mind.actorAdam, RATE);
    // Too predictable? Then variety is worth more from now on. Too wild? Then less.
    this.dGrad[0] = -(sum / n + WANTED_VARIETY);
    adamStep(mind.logAlpha, this.dGrad, mind.alphaAdam, RATE);
  }
}

export const SAC: Algorithm = {
  id: 'sac',
  start(runSeed) {
    const mind = newMind(runSeed);
    const actor = new Float64Array(PARAM_COUNT + MOVES * (HIDDEN + 1));
    actor.set(mind.params);
    const coach = (k: number): Float64Array => randomWeights(new Rng(mixSeed(runSeed, k, 6)), COACH, 0.1);
    const coaches: [Float64Array, Float64Array] = [coach(1), coach(2)];
    return {
      ...mind,
      notebook: newNotebook(PAGES),
      moments: 0,
      beginner: true,
      studied: 0,
      actor,
      actorAdam: adamState(actor.length),
      coaches,
      coachAdams: [adamState(coaches[0].length), adamState(coaches[1].length)],
      calmCoaches: [Float64Array.from(coaches[0]), Float64Array.from(coaches[1])],
      logAlpha: Float64Array.of(ln(FIRST_ALPHA)),
      alphaAdam: adamState(1),
    } satisfies SacMind;
  },
  plan(m, runSeed, task) {
    const mind = m as SacMind;
    const how: Explore = mind.beginner && mind.moments < RANDOM_START ? { kind: 'random' } : { kind: 'own', head: Float32Array.from(mind.actor.subarray(PARAM_COUNT)) };
    const seeds = Array.from({ length: MOMENTS }, (_, i) => practiceSeed(runSeed, mind.round, i));
    return [
      {
        ...task,
        params: mind.params,
        norm: mind.norm,
        kind: { explore: { how, noiseSeed: mixSeed(runSeed, mind.round, 2), seeds, moments: MOMENTS } },
      },
    ];
  },
  // The old pages carry the points of the old level. The coaches keep their experience and get a new notebook.
  graduate(m) {
    Object.assign(m as SacMind, { notebook: newNotebook(PAGES), moments: 0, beginner: false });
  },
  learn(m, runSeed, results) {
    const mind = m as SacMind;
    let fresh = 0;
    for (const t of results.flatMap((r) => r.traces)) {
      writeDown(mind.notebook, t);
      fresh += t.rewards.length;
    }
    mind.moments += fresh;
    noteWhatWasSeen(mind, results);
    if (mind.moments >= RANDOM_START) {
      clearDesk();
      const study = new Study(mind);
      const rng = new Rng(mixSeed(runSeed, mind.round, 5));
      for (let i = 0; i < fresh * STUDY.perMoment; i++) study.step(rng);
    }
    mind.params = Float32Array.from(mind.actor.subarray(0, PARAM_COUNT));
    mind.round++;
  },
};
