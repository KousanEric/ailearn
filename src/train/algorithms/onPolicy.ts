// Three algorithms that learn from what they have just done, and then throw it away:
//   REINFORCE (Williams, 1992): do more of what came before a good result. One careful step per batch.
//   PPO (Schulman and others, 2017): a coach predicts how well things are going. Do more of what beat
//        the prediction, go over the batch several times, but never move far from the old behaviour.
//   GRPO (Shao and others, 2024): no coach. Several tries from the same start are compared with each other.
//        Made for language models; here one "answer" is one whole attempt on the chair.
import { Rng, exp, ln, mixSeed, tanh } from '../../sim/det.ts';
import { ACT_SIZE, OBS_SIZE } from '../../sim/policy.ts';
import { MOVES, type Trace } from '../explore.ts';
import { type AdamState, Net, adamState, adamStep } from '../nn.ts';
import type { Job, JobResult } from '../rollouts.ts';
import { ACTOR, type Algorithm, GAMMA, type Mind, WEIGHTS, newMind, normalise, noteWhatWasSeen, practiceSeed, randomWeights, shuffled } from './common.ts';

const COACH = [OBS_SIZE, 64, 64, 1] as const;

export interface Recipe {
  id: 'reinforce' | 'ppo' | 'grpo';
  /** How often the batch is gone over, and in portions of how many moments (0: all at once). */
  passes: number;
  portion: number;
  rate: number;
  /** How far the chance of a movement may change in one round (0.2 = 20%), or 0 for no limit. */
  limit: number;
}
export const RECIPES: Record<Recipe['id'], Recipe> = {
  reinforce: { id: 'reinforce', passes: 1, portion: 0, rate: 3e-3, limit: 0 },
  ppo: { id: 'ppo', passes: 10, portion: 128, rate: 3e-4, limit: 0.2 },
  grpo: { id: 'grpo', passes: 4, portion: 256, rate: 3e-4, limit: 0.2 },
};
/** REINFORCE and PPO practise for this many moments per round: 82 seconds. */
const MOMENTS = 4096;
const JOBS = 4;
/** GRPO: this many starts, and this many tries from each. */
const STARTS = 4;
const TRIES = 8;
const COACH_RATE = 1e-3;
const LAMBDA = 0.95;
/** Stop going over the batch when the behaviour has already changed this much. */
const FAR_ENOUGH = 0.03;
const FIRST_SIGMA = 0.15;
const SIGMA_MIN = 0.03;

interface OnPolicyMind extends Mind {
  actor: Float64Array;
  actorAdam: AdamState;
  /** Size of the variations for every movement, as a logarithm. Learned. */
  logSigma: Float64Array;
  sigmaAdam: AdamState;
  coach: Float64Array;
  coachAdam: AdamState;
}

/** How good was every single movement? This is where the three algorithms really differ. */
export function credit(id: Recipe['id'], traces: readonly Trace[], values: Float64Array | null): { credit: Float64Array; targets: Float64Array } {
  const n = traces.reduce((s, t) => s + t.rewards.length, 0);
  const out = new Float64Array(n);
  const targets = new Float64Array(n);
  let at = 0;
  if (id === 'grpo') {
    // Whole attempts against the others from the same start, TRIES in a row.
    for (let g = 0; g < traces.length; g += TRIES) {
      const group = traces.slice(g, g + TRIES);
      const scores = group.map((t) => t.rewards.reduce((s, r) => s + r, 0));
      const mean = scores.reduce((s, x) => s + x, 0) / group.length;
      const spread = Math.sqrt(scores.reduce((s, x) => s + (x - mean) ** 2, 0) / group.length);
      group.forEach((t, i) => {
        // Every attempt has the same total say, however long it lasted.
        const share = n / traces.length / t.rewards.length;
        out.fill((share * ((scores[i] as number) - mean)) / (spread + 1e-6), at, at + t.rewards.length);
        at += t.rewards.length;
      });
    }
    return { credit: out, targets };
  }
  let row = 0; // values also has a row for the end of every attempt
  for (const t of traces) {
    const T = t.rewards.length;
    let future = 0;
    for (let k = T - 1; k >= 0; k--) {
      const r = t.rewards[k]!;
      if (values) {
        const next = k === T - 1 && t.failed ? 0 : values[row + k + 1]!;
        const surprise = r + GAMMA * next - values[row + k]!; // better or worse than the coach expected
        future = surprise + GAMMA * LAMBDA * (k === T - 1 ? 0 : future);
        targets[at + k] = future + values[row + k]!;
      } else future = r + GAMMA * future;
      out[at + k] = future;
    }
    at += T;
    row += T + 1;
  }
  standardise(out);
  return { credit: out, targets };
}
function standardise(x: Float64Array): void {
  let mean = 0;
  for (const v of x) mean += v / x.length;
  let sq = 0;
  for (const v of x) sq += (v - mean) ** 2 / x.length;
  const scale = 1 / (Math.sqrt(sq) + 1e-8);
  for (let i = 0; i < x.length; i++) x[i] = (x[i]! - mean) * scale;
}

function make(recipe: Recipe): Algorithm {
  const { id, passes, portion, rate, limit } = recipe;
  return {
    id,
    start(runSeed) {
      const mind = newMind(runSeed);
      const coach = id === 'ppo' ? randomWeights(new Rng(mixSeed(runSeed, 0, 6)), COACH, 0.1) : new Float64Array(0);
      return {
        ...mind,
        actor: Float64Array.from(mind.params),
        actorAdam: adamState(mind.params.length),
        logSigma: new Float64Array(MOVES).fill(ln(FIRST_SIGMA)),
        sigmaAdam: adamState(MOVES),
        coach,
        coachAdam: adamState(coach.length),
      } satisfies OnPolicyMind;
    },

    plan(m, runSeed) {
      const mind = m as OnPolicyMind;
      const how = { kind: 'noise' as const, sigma: Array.from(mind.logSigma, exp) };
      const job = (noise: number, seeds: number[], moments: number): Omit<Job, 'id'> => ({
        level: 1,
        weights: WEIGHTS,
        free: false,
        params: mind.params,
        norm: mind.norm,
        kind: { explore: { how, noiseSeed: mixSeed(runSeed, mind.round, 2, noise), seeds, moments } },
      });
      if (id === 'grpo') return Array.from({ length: STARTS }, (_, s) => job(s, new Array<number>(TRIES).fill(practiceSeed(runSeed, mind.round, s)), Infinity));
      const each = MOMENTS / JOBS;
      return Array.from({ length: JOBS }, (_, j) => job(j, Array.from({ length: each }, (_, i) => practiceSeed(runSeed, mind.round, j * each + i)), each));
    },

    learn(m, runSeed, results) {
      const mind = m as OnPolicyMind;
      const traces = results.flatMap((r: JobResult) => r.traces);
      const n = traces.reduce((s, t) => s + t.rewards.length, 0);
      const actor = new Net(ACTOR, 'tanh', mind.actor);
      const coach = id === 'ppo' ? new Net(COACH, 'tanh', mind.coach) : null;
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
      const { credit: good, targets } = credit(id, traces, values);
      const before = new Float64Array(n);
      likelihood(actor.forward(x, n), did, mind.logSigma, n, before);

      const rng = new Rng(mixSeed(runSeed, mind.round, 5));
      const size = portion || n;
      const bx = new Float64Array(size * OBS_SIZE);
      const ba = new Float64Array(size * MOVES);
      const now = new Float64Array(size);
      const dOut = new Float64Array(size * ACT_SIZE);
      const dSigma = new Float64Array(MOVES);
      const dValue = new Float64Array(size);
      learning: for (let pass = 0; pass < passes; pass++) {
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
          likelihood(out, ba, mind.logSigma, count, now);
          dOut.fill(0);
          let moved = 0;
          for (let i = 0; i < count; i++) {
            const o = order[from + i]!;
            const change = Math.max(-20, Math.min(20, now[i]! - before[o]!));
            const ratio = exp(change);
            moved += (ratio - 1 - change) / count;
            const g = good[o]!;
            // Already moved past the limit in the helpful direction? Then this moment has had its say.
            if (limit && (g > 0 ? ratio > 1 + limit : ratio < 1 - limit)) continue;
            const pull = (g * (limit ? ratio : 1)) / count;
            for (let k = 0; k < MOVES; k++) {
              const mean = tanh(out[i * ACT_SIZE + k]!);
              const s = exp(-mind.logSigma[k]!);
              const z = (ba[i * MOVES + k]! - mean) * s;
              dOut[i * ACT_SIZE + k] = -pull * z * s * (1 - mean * mean);
              dSigma[k]! -= pull * (z * z - 1);
            }
          }
          if (limit && moved > FAR_ENOUGH) break learning;
          actor.backward(dOut, count);
          adamStep(mind.actor, actor.grads, mind.actorAdam, rate, 0.5);
          adamStep(mind.logSigma, dSigma, mind.sigmaAdam, rate, 0.5);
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
      mind.round++;
    },
  };
}

/** Logarithm of how likely every movement was (constant parts left out). */
function likelihood(out: Float64Array, did: Float64Array, logSigma: Float64Array, n: number, to: Float64Array): void {
  const s = Array.from(logSigma, (v) => exp(-v));
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < MOVES; k++) {
      const z = (did[i * MOVES + k]! - tanh(out[i * ACT_SIZE + k]!)) * s[k]!;
      sum -= 0.5 * z * z + logSigma[k]!;
    }
    to[i] = sum;
  }
}

export const REINFORCE = make(RECIPES.reinforce);
export const PPO = make(RECIPES.ppo);
export const GRPO = make(RECIPES.grpo);
