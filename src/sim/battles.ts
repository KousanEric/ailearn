// The two events in which one AI fights another: what is different between them, for everything that works with both.
import type { MainModule } from '@mujoco/mujoco';
import type { Actor, EventSim, How } from './attempt.ts';
import { DuelAttempts, Duels, GOAL_SENSES, OPPONENT_SENSES } from './duelAttempt.ts';
import { DUEL_RULES } from './duelJudge.ts';
import type { EventId } from './events.ts';
import type { LevelId } from './judge.ts';
import { ROLL_OPPONENT_SENSES } from './rollAttempt.ts';
import { RollDuelAttempts, RollDuels } from './rollDuel.ts';
import { ROLL_RULES } from './rollJudge.ts';

export const BATTLE_IDS = ['duel', 'roll'] as const satisfies readonly EventId[];
export type BattleId = (typeof BATTLE_IDS)[number];
/** The event of a page about matches: ?event=roll. */
export const battleOf = (search: string): BattleId => BATTLE_IDS.find((id) => id === new URLSearchParams(search).get('event')) ?? 'duel';
export const isBattle = (event: string): event is BattleId => BATTLE_IDS.some((x) => x === event);

/** From the first of these senses up to the one after the last. */
type Senses = readonly [number, number];
/** What every match has, whatever the event. */
export interface Fight {
  seed: number;
  /** 0 = A, 1 = B, null = a draw. */
  winner: 0 | 1 | null;
  seconds: number;
  how: How | null;
  losses: readonly (string | null)[];
  /** The simulation went wrong: the match does not count. */
  void: string | null;
  /** 30 fps states of everything, only when recording. */
  frames: Float32Array[];
}
/** Where two people meet. The same people, the same seed and the same limit give the same match again. */
export interface Arena {
  readonly sim: EventSim['sim'];
  /** `limit`: a draw after so many seconds, MATCH_TIME if nothing else is said. */
  match(actors: readonly [Actor, Actor], seed: number, options?: { limit?: number; record?: boolean }): Fight;
  /** The same match a little at a time: with `record`, it gives every picture as soon as it is calculated. Several rings can take turns. */
  play(actors: readonly [Actor, Actor], seed: number, options?: { limit?: number; record?: boolean }): Generator<Float32Array, Fight, void>;
}
interface Battle {
  arena(mj: MainModule): Arena;
  /** A match, seen by the one who learns. */
  open(mj: MainModule): EventSim;
  opponentSenses: Senses;
  /** How long a match could last before D-111. What was recorded then is played again with it. */
  firstTime: number;
  /** Senses that tell where to go, which at the first levels of the basics mean nothing yet, and the level that gives them a meaning. */
  goal?: { senses: Senses; from: number };
  /** The level of the basics that is like a match without an opponent, if a different level came after it: who practises that one can forget this one (D-115). */
  alone?: LevelId;
}
export const BATTLES: Record<BattleId, Battle> = {
  duel: { arena: (mj) => new Duels(mj), open: (mj) => new DuelAttempts(mj), firstTime: DUEL_RULES.matchTime, opponentSenses: OPPONENT_SENSES, goal: { senses: GOAL_SENSES, from: 3 } },
  roll: { arena: (mj) => new RollDuels(mj), open: (mj) => new RollDuelAttempts(mj), firstTime: ROLL_RULES.matchTime, opponentSenses: ROLL_OPPONENT_SENSES, alone: 3 },
};
