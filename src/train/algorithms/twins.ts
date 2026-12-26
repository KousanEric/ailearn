// The twins: GRPO and PPO. Both practise in rounds, take small steps towards the movements that were
// judged good, never move far from the old behaviour in one round, and then throw the round away.
// Here they practise in exactly the same way, with the same settings. One thing is different: who judges.
//   GRPO (Shao and others, 2024): the other tries. Eight tries from the same start are compared, and all
//        movements of a try get the same praise or blame. Made for language models; one "answer" is one try here.
//   PPO (Schulman and others, 2017): a coach. A second brain predicts how well things are going, and every
//        single movement is praised or blamed for what it did to that prediction.
import { Rng, exp, ln, mixSeed, tanh } from '../../sim/det.ts';
import type { BrainShape } from '../../sim/policy.ts';
import type { Trace } from '../explore.ts';
import { type AdamState, Net, adamState, adamStep, clearDesk } from '../nn.ts';
import type { JobResult } from '../rollouts.ts';
import { type Algorithm, GAMMA, type Mind, actorSizes, inGroups, newMind, normalise, noteWhatWasSeen, randomWeights, shuffled, SCALE } from './common.ts';

const coachSizes = ({ obs, hidden }: BrainShape): number[] => [obs, 2 * hidden, 2 * hidden, 1];

export type Judge = 'grpo' | 'ppo';
/** Tries from the same start. */
const TRIES = 8;
/**
 * A round is as many starts as it takes for about this many moments of practice: 4096 for the brain of the
 * sitting events (82 seconds). A brain that is twice as wide has four times as much to learn from a round.
 */
const moments = ({ hidden }: BrainShape): number => 4 * hidden * hidden;
const STARTS = { first: 4, min: 2, max: 16 };
/** How often a round is gone over, and in how many portions. */
const PASSES = 10;
const PORTIONS = 32;
const RATE = 3e-4;
/** How far the chance of a movement may change in one round: 20%. */
const LIMIT = 0.2;
/** Stop going over the round when the behaviour has already changed this much. */
const FAR_ENOUGH = 0.03;
const firstSigma = ({ vary = 0.15 }: BrainShape): number => vary;
const SIGMA_MIN = 0.03;
const COACH_RATE = 1e-3;
/** How far a coach looks ahead before trusting the prediction. */
const LAMBDA = 0.95;

interface TwinMind extends Mind {
  /** Starts in the next round. */
  starts: number;
  actor: Float64Array;
  actorAdam: AdamState;
  /** Size of the variations for every movement, as a logarithm. Learned. */
  logSigma: Float64Array;
  sigmaAdam: AdamState;
  coach: Float64Array;
  coachAdam: AdamState;
}

/** How good was every single movement? This is the only difference between the twins. */
export function judge(id: Judge, traces: readonly Trace[], values: Float64Array | null, size = TRIES): { praise: Float64Array; targets: Float64Array } {
  const n = traces.reduce((s, t) => s + t.rewards.length, 0);
  const praise = new Float64Array(n);
  const targets = new Float64Array(n);
  let at = 0;
  if (id === 'grpo') {
    // Whole tries against the others from the same start. They come one after another.
    for (let g = 0; g < traces.length; g += size) {
      const group = traces.slice(g, g + size);
      const scores = group.map((t) => t.rewards.reduce((s, r) => s + r, 0));
      const mean = scores.reduce((s, x) => s + x, 0) / group.length;
      const spread = Math.sqrt(scores.reduce((s, x) => s + (x - mean) ** 2, 0) / group.length);
      group.forEach((t, i) => {
        // Every try has the same total say, however long it lasted.
        const share = n / traces.length / t.rewards.length;
        praise.fill((share * ((scores[i] as number) - mean)) / (spread + 1e-6), at, at + t.rewards.length);
        at += t.rewards.length;
      });
    }
    return { praise, targets };
  }
  let row = 0; // values also has a row for the end of every attempt
  for (const t of traces) {
    const T = t.rewards.length;
    let future = 0;
    for (let k = T - 1; k >= 0; k--) {
      const next = k === T - 1 && t.failed ? 0 : values![row + k + 1]!;
      const surprise = SCALE * t.rewards[k]! + GAMMA * next - values![row + k]!; // better or worse than the coach expected
      future = surprise + GAMMA * LAMBDA * (k === T - 1 ? 0 : future);
      targets[at + k] = future + values![row + k]!;
      praise[at + k] = future;
    }
    at += T;
    row += T + 1;
  }
  standardise(praise);
  return { praise, targets };
}
function standardise(x: Float64Array): void {
  let mean = 0;
  for (const v of x) mean += v / x.length;
  let sq = 0;
  for (const v of x) sq += (v - mean) ** 2 / x.length;
  const scale = 1 / (Math.sqrt(sq) + 1e-8);
  for (let i = 0; i < x.length; i++) x[i] = (x[i]! - mean) * scale;
}

function make(id: Judge): Algorithm {
  return {
    id,
    start(runSeed, shape) {
      const mind = newMind(runSeed, shape);
      const { moves } = mind.shape;
      const coach = id === 'ppo' ? randomWeights(new Rng(mixSeed(runSeed, 0, 6)), coachSizes(mind.shape), 0.1) : new Float64Array(0);
      return {
        ...mind,
        starts: STARTS.first,
        actor: Float64Array.from(mind.params),
        actorAdam: adamState(mind.params.length),
        logSigma: new Float64Array(moves).fill(ln(firstSigma(mind.shape))),
        sigmaAdam: adamState(moves),
        coach,
        coachAdam: adamState(coach.length),
      } satisfies TwinMind;
    },

    vary: (m) => ({ kind: 'noise', sigma: Array.from((m as TwinMind).logSigma, exp) }),
    plan(m, runSeed, task) {
      return inGroups(m, runSeed, task, this.vary!(m), (m as TwinMind).starts, TRIES);
    },

    // By now the variations are tiny. Something new has to be found, so they start wide again. Not where it goes on with
    // what it can do already. In the duels, who sways widely loses nearly every match against a steady opponent, and learns
    // only that everything is lost (D-092).
    graduate(m, same = false) {
      const mind = m as TwinMind;
      if (same) return;
      mind.logSigma = new Float64Array(mind.shape.moves).fill(ln(firstSigma(mind.shape)));
      mind.sigmaAdam = adamState(mind.shape.moves);
      mind.starts = STARTS.first;
    },

    learn(m, runSeed, results) {
      const mind = m as TwinMind;
      const { obs: OBS_SIZE, act: ACT_SIZE, moves: MOVES } = mind.shape;
      const traces = results.flatMap((r: JobResult) => r.traces);
      const n = traces.reduce((s, t) => s + t.rewards.length, 0);
      clearDesk();
      const actor = new Net(actorSizes(mind.shape), 'tanh', mind.actor);
      const coach = id === 'ppo' ? new Net(coachSizes(mind.shape), 'tanh', mind.coach) : null;
      // Everything lived in this round, one row per moment.
      const x = new Float64Array(n * OBS_SIZE);
      const did = new Float64Array(n * MOVES);
      const withEnds = coach ? new Float64Array((n + traces.length) * OBS_SIZE) : null;
      let at = 0;
      let row = 0;
      for (const t of traces) {
        const T = t.rewards.length;
        for (let k = 0; k < T; k++) normalise(t.obs, k, mind.norm, x, at + k);
        if (withEnds) for (let k = 0; k <= T; k++) normalise(t.obs, k, mind.norm, withEnds, row + k);
        did.set(t.actions, at * MOVES);
        at += T;
        row += T + 1;
      }
      const values = coach && withEnds ? Float64Array.from(coach.forward(withEnds, n + traces.length).subarray(0, n + traces.length)) : null;
      const { praise, targets } = judge(id, traces, values, traces.length / mind.starts);
      const before = new Float64Array(n);
      likelihood(actor.forward(x, n), did, mind.logSigma, n, ACT_SIZE, before);

      const rng = new Rng(mixSeed(runSeed, mind.round, 5));
      const size = moments(mind.shape) / PORTIONS;
      const bx = new Float64Array(size * OBS_SIZE);
      const ba = new Float64Array(size * MOVES);
      const now = new Float64Array(size);
      const dOut = new Float64Array(size * ACT_SIZE);
      const dSigma = new Float64Array(MOVES);
      const dValue = new Float64Array(size);
      learning: for (let pass = 0; pass < PASSES; pass++) {
        const order = shuffled(n, rng);
        for (let from = 0; from < n; from += size) {
          const count = Math.min(size, n - from);
          if (count < size / 2 && from > 0) break; // a tiny rest would count too much
          for (let i = 0; i < count; i++) {
            const o = order[from + i]!;
            for (let k = 0; k < OBS_SIZE; k++) bx[i * OBS_SIZE + k] = x[o * OBS_SIZE + k]!;
            for (let k = 0; k < MOVES; k++) ba[i * MOVES + k] = did[o * MOVES + k]!;
          }
          const out = actor.forward(bx, count);
          likelihood(out, ba, mind.logSigma, count, ACT_SIZE, now);
          dOut.fill(0);
          let moved = 0;
          for (let i = 0; i < count; i++) {
            const o = order[from + i]!;
            const change = Math.max(-20, Math.min(20, now[i]! - before[o]!));
            const ratio = exp(change);
            moved += (ratio - 1 - change) / count;
            const g = praise[o]!;
            // Already moved past the limit in the helpful direction? Then this moment has had its say.
            if (g > 0 ? ratio > 1 + LIMIT : ratio < 1 - LIMIT) continue;
            const pull = (g * ratio) / count;
            for (let k = 0; k < MOVES; k++) {
              const mean = tanh(out[i * ACT_SIZE + k]!);
              const s = exp(-mind.logSigma[k]!);
              const z = (ba[i * MOVES + k]! - mean) * s;
              dOut[i * ACT_SIZE + k] = -pull * z * s * (1 - mean * mean);
              dSigma[k]! -= pull * (z * z - 1);
            }
          }
          if (moved > FAR_ENOUGH) break learning;
          actor.backward(dOut, count);
          adamStep(mind.actor, actor.grads, mind.actorAdam, RATE, 0.5);
          adamStep(mind.logSigma, dSigma, mind.sigmaAdam, RATE, 0.5);
          for (let k = 0; k < MOVES; k++) mind.logSigma[k] = Math.max(ln(SIGMA_MIN), Math.min(0, mind.logSigma[k]!));
          if (coach) {
            const v = coach.forward(bx, count);
            for (let i = 0; i < count; i++) dValue[i] = (v[i]! - targets[order[from + i]!]!) / count;
            coach.backward(dValue, count);
            adamStep(mind.coach, coach.grads, mind.coachAdam, COACH_RATE, 0.5);
          }
        }
      }
      mind.params = Float32Array.from(mind.actor);
      noteWhatWasSeen(mind, results);
      // Longer tries, fewer starts: a round stays about the same amount of practice.
      mind.starts = Math.max(STARTS.min, Math.min(STARTS.max, Math.round(moments(mind.shape) / (TRIES * (n / traces.length)))));
      mind.round++;
    },
  };
}

/** Logarithm of how likely every movement was (constant parts left out). */
function likelihood(out: Float64Array, did: Float64Array, logSigma: Float64Array, n: number, width: number, to: Float64Array): void {
  const s = Array.from(logSigma, (v) => exp(-v));
  const MOVES = s.length;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < MOVES; k++) {
      const z = (did[i * MOVES + k]! - tanh(out[i * width + k]!)) * s[k]!;
      sum -= 0.5 * z * z + logSigma[k]!;
    }
    to[i] = sum;
  }
}

export const GRPO = make('grpo');
export const PPO = make('ppo');
