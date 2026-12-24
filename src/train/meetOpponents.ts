// The first duel after the basics. Everybody learned the basics alone, so the senses about the opponent were always zero.
// Two things go wrong if they suddenly are not (found with the league, D-086):
// - Every sense is divided by how much it usually varies. These never varied, so they come out a hundred times too large.
// - The brain has connections from these senses which were never used, so they still have their random first values.
// Together they drown everything else: somebody who stood for 5 seconds alone fell within one second.
// So these senses get their natural size, and their connections begin at zero. The first duel is then fought with
// exactly the balance that was learned alone, and what the opponent means has to be learned.
import type { BrainShape, ObsNorm } from '../sim/policy.ts';
import type { Mind } from './algorithms/index.ts';
import { normFrom } from './es.ts';

/** From the first of these senses up to the one after the last. */
type Senses = readonly [number, number];
type Weights = Float32Array | Float64Array;

/** The connections of the first layer that come from these senses. Every network sees the senses first, then perhaps a movement. */
function cut(weights: Weights, inputs: number, cells: number, [from, to]: Senses): void {
  for (let c = 0; c < cells; c++) weights.fill(0, c * (inputs + 1) + from, c * (inputs + 1) + to);
}

/** Changes everything an AI knows, whatever its way of practising. */
export function meetOpponents<M extends Mind>(mind: M, senses: Senses): M {
  const { obs, hidden, moves } = mind.shape;
  const m = mind as Mind & Partial<Record<'actor' | 'calmActor' | 'coach' | 'change', Float64Array> & Record<'coaches' | 'calmCoaches' | 'predictors', Float64Array[]>>;
  for (const brain of [m.params, m.actor, m.calmActor]) if (brain) cut(brain, obs, hidden, senses);
  // Two kinds of coaches: PPO's judges a situation, the others judge a movement in a situation.
  if (m.coach?.length) cut(m.coach, obs, 2 * hidden, senses);
  for (const coach of [...(m.coaches ?? []), ...(m.calmCoaches ?? [])]) cut(coach, obs + moves, 2 * hidden, senses);
  for (const p of m.predictors ?? []) cut(p, obs + moves, 4 * hidden, senses);
  m.change?.fill(0); // MBPO measures again how much every sense changes in a moment
  // As if these senses had varied by about 1 (a metre, a metre per second) all the time. What is really seen is added from now on.
  const n = m.obsStats[2 * obs]!;
  for (let i = senses[0]; i < senses[1]; i++) [m.obsStats[i], m.obsStats[obs + i]] = [0, n];
  m.norm = normFrom(m.obsStats, mind.shape.least);
  return mind;
}

/** The same for a stored brain that is only going to be tested. */
export function brainMeets(params: Float32Array, norm: ObsNorm, { obs, hidden }: BrainShape, senses: Senses): { params: Float32Array; norm: ObsNorm } {
  const out = { params: Float32Array.from(params), norm: { mean: Float32Array.from(norm.mean), scale: Float32Array.from(norm.scale) } };
  cut(out.params, obs, hidden, senses);
  out.norm.mean.fill(0, ...senses);
  out.norm.scale.fill(1, ...senses);
  return out;
}
