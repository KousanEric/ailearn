// MBPO, model-based policy optimisation (Janner and others, 2019): the one with imagination.
// It learns two things. First, to predict: "if I am in this situation and do this, what happens next?"
// Then it practises short moments in its head, starting from situations it has really been in, and studies
// them like SAC does, together with real ones. Only a tenth of a second at a time: guesses about guesses
// soon have nothing to do with the world any more.
import { Rng, exp, fillNoise, mixSeed, tanh } from '../../sim/det.ts';
import { ACT_SIZE, HIDDEN, OBS_SIZE } from '../../sim/policy.ts';
import { MOVES, limitLogSigma } from '../explore.ts';
import { type AdamState, Net, adamState, adamStep, clearDesk } from '../nn.ts';
import { type Notebook, RANDOM_START, anyPage, newNotebook, writeDown } from './book.ts';
import { type Algorithm, SCALE, normalise, noteWhatWasSeen, randomWeights } from './common.ts';
import { SAC, type SacMind, Study } from './notebook.ts';

const IN = OBS_SIZE + MOVES;
/** Situation and movement in; change of the situation, points, and "is this a fall?" out. */
const PREDICTOR = [IN, 128, 128, OBS_SIZE + 2] as const;
const POINTS = OBS_SIZE;
const FALL = OBS_SIZE + 1;
const WIDTH = ACT_SIZE + MOVES;
const ACTOR = [OBS_SIZE, HIDDEN, HIDDEN, WIDTH] as const;

/** Three predictors: where they disagree, no single mistake can be trusted for long. */
const PREDICTORS = 3;
const PREDICTOR_RATE = 1e-3;
const FIRST_LESSONS = 2000; // study steps of every predictor before the first dream
const LESSONS = 60; // and in every later round
const BATCH = 64;
const STARTS = 256; // dreams per round
const AHEAD = 5; // moments per dream
const DREAM_PAGES = 60_000; // older dreams are about an older self
const REAL = 16; // of the 64 moments per study step, this many really happened
const PER_MOMENT = 2; // study steps for every new real moment

interface DreamerMind extends SacMind {
  predictors: Float64Array[];
  predictorAdams: AdamState[];
  dreams: Notebook;
  /** Typical size of a change within one moment, for every sense. */
  change: Float64Array;
}

/** The predictors study real moments. */
function predict(mind: DreamerMind, nets: readonly Net[], lessons: number, rng: Rng): void {
  const { notebook: book, norm, change } = mind;
  const size = book.marks.length;
  const x = new Float64Array(BATCH * OBS_SIZE);
  const xa = new Float64Array(BATCH * IN);
  const d = new Float64Array(BATCH * (OBS_SIZE + 2));
  const rows = new Uint32Array(BATCH);
  for (const [p, net] of nets.entries()) {
    for (let s = 0; s < lessons; s++) {
      for (let b = 0; b < BATCH; b++) {
        const i = (rows[b] = anyPage(book, rng));
        normalise(book.obs, i, norm, x, b);
        for (let k = 0; k < OBS_SIZE; k++) xa[b * IN + k] = x[b * OBS_SIZE + k]!;
        for (let k = 0; k < MOVES; k++) xa[b * IN + OBS_SIZE + k] = book.actions[i * MOVES + k]!;
      }
      const out = net.forward(xa, BATCH);
      for (let b = 0; b < BATCH; b++) {
        const i = rows[b]!;
        const at = b * (OBS_SIZE + 2);
        const fell = book.marks[i] === 1;
        const j = (i + 1) % size;
        for (let k = 0; k < OBS_SIZE; k++) {
          // After a fall nothing is written down about the situation, so there is nothing to compare with.
          const real = Math.max(-10, Math.min(10, (book.obs[j * OBS_SIZE + k]! - book.obs[i * OBS_SIZE + k]!) / change[k]!));
          d[at + k] = fell ? 0 : (out[at + k]! - real) / BATCH;
        }
        d[at + POINTS] = fell ? 0 : (5 * (out[at + POINTS]! - book.rewards[i]!)) / BATCH;
        d[at + FALL] = (5 * (1 / (1 + exp(-out[at + FALL]!)) - (fell ? 1 : 0))) / BATCH;
      }
      net.backward(d, BATCH);
      adamStep(net.params, net.grads, mind.predictorAdams[p]!, PREDICTOR_RATE);
    }
  }
}

/** Short moments in the head, from situations that were really lived. */
function dream(mind: DreamerMind, nets: readonly Net[], rng: Rng): void {
  const { notebook: book, norm, change } = mind;
  const actor = new Net(ACTOR, 'tanh', mind.actor);
  const n = STARTS;
  const now = new Float32Array(n * OBS_SIZE);
  const x = new Float64Array(n * OBS_SIZE);
  const xa = new Float64Array(n * IN);
  const noise = new Float64Array(n * MOVES);
  const awake = new Uint8Array(n);
  const seen = Array.from({ length: n }, () => [] as number[]);
  const did = Array.from({ length: n }, () => [] as number[]);
  const earned = Array.from({ length: n }, () => [] as number[]);
  for (let b = 0; b < n; b++) {
    const i = anyPage(book, rng);
    now.set(book.obs.subarray(i * OBS_SIZE, (i + 1) * OBS_SIZE), b * OBS_SIZE);
  }
  for (let t = 0; t < AHEAD; t++) {
    for (let b = 0; b < n; b++) normalise(now, b, norm, x, b);
    const out = actor.forward(x, n);
    fillNoise(noise, rng);
    for (let b = 0; b < n; b++) {
      for (let k = 0; k < OBS_SIZE; k++) xa[b * IN + k] = x[b * OBS_SIZE + k]!;
      for (let k = 0; k < MOVES; k++) xa[b * IN + OBS_SIZE + k] = tanh(out[b * WIDTH + k]! + exp(limitLogSigma(out[b * WIDTH + ACT_SIZE + k]!)) * noise[b * MOVES + k]!);
    }
    const guesses = nets.map((net) => net.forward(xa, n));
    for (let b = 0; b < n; b++) {
      const guess = guesses[Math.floor(rng.uniform() * nets.length)]!;
      if (awake[b]) continue;
      const at = b * (OBS_SIZE + 2);
      for (let k = 0; k < OBS_SIZE; k++) seen[b]!.push(now[b * OBS_SIZE + k]!);
      for (let k = 0; k < MOVES; k++) did[b]!.push(xa[b * IN + OBS_SIZE + k]!);
      const fell = guess[at + FALL]! > 0;
      earned[b]!.push(fell ? 0 : guess[at + POINTS]! / SCALE);
      if (fell) awake[b] = 1;
      else for (let k = 0; k < OBS_SIZE; k++) now[b * OBS_SIZE + k]! += Math.max(-10, Math.min(10, guess[at + k]!)) * change[k]!;
    }
  }
  for (let b = 0; b < n; b++) {
    for (let k = 0; k < OBS_SIZE; k++) seen[b]!.push(awake[b] ? 0 : now[b * OBS_SIZE + k]!);
    writeDown(mind.dreams, { obs: Float32Array.from(seen[b]!), actions: Float32Array.from(did[b]!), rewards: Float32Array.from(earned[b]!), failed: awake[b] === 1 });
  }
}

/** How much does every sense change within a moment? */
function measureChange(mind: DreamerMind, rng: Rng): void {
  const { notebook: book, change } = mind;
  const count = 2000;
  const sum = new Float64Array(OBS_SIZE);
  for (let c = 0; c < count; c++) {
    let i: number;
    do i = anyPage(book, rng);
    while (book.marks[i] === 1);
    const j = (i + 1) % book.marks.length;
    for (let k = 0; k < OBS_SIZE; k++) sum[k]! += (book.obs[j * OBS_SIZE + k]! - book.obs[i * OBS_SIZE + k]!) ** 2;
  }
  for (let k = 0; k < OBS_SIZE; k++) change[k] = Math.max(1e-5, Math.sqrt(sum[k]! / count));
}

export const MBPO: Algorithm = {
  id: 'mbpo',
  start(runSeed) {
    const predictors = Array.from({ length: PREDICTORS }, (_, p) => randomWeights(new Rng(mixSeed(runSeed, p, 9)), PREDICTOR, 0.1));
    return {
      ...(SAC.start(runSeed) as SacMind),
      predictors,
      predictorAdams: predictors.map((p) => adamState(p.length)),
      dreams: newNotebook(DREAM_PAGES),
      change: new Float64Array(OBS_SIZE),
    } satisfies DreamerMind;
  },
  vary: (m) => SAC.vary!(m),
  plan: SAC.plan,
  // The world has not changed with the level, but the points have: the predictors start with a new notebook too.
  graduate(m) {
    SAC.graduate?.(m);
    Object.assign(m as DreamerMind, { dreams: newNotebook(DREAM_PAGES) });
  },
  learn(m, runSeed, results) {
    const mind = m as DreamerMind;
    let fresh = 0;
    for (const t of results.flatMap((r) => r.traces)) {
      writeDown(mind.notebook, t);
      fresh += t.rewards.length;
    }
    mind.moments += fresh;
    noteWhatWasSeen(mind, results);
    if (mind.moments >= RANDOM_START) {
      clearDesk();
      const rng = new Rng(mixSeed(runSeed, mind.round, 5));
      const nets = mind.predictors.map((p) => new Net(PREDICTOR, 'relu', p));
      // Measured once and then kept, or everything learned so far would change its meaning.
      const first = mind.change[0] === 0;
      if (first) measureChange(mind, rng);
      predict(mind, nets, first ? FIRST_LESSONS : LESSONS, rng);
      dream(mind, nets, rng);
      const study = new Study(mind);
      for (let i = 0; i < fresh * PER_MOMENT; i++) study.step(rng, (b) => (b < REAL ? mind.notebook : mind.dreams));
    }
    mind.params = Float32Array.from(mind.actor.subarray(0, mind.params.length));
    mind.round++;
  },
};
