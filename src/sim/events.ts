// All events that can be learned. To add one: a physics model, a judge and a class that plays one attempt.
import type { OpenEvent } from './attempt.ts';
import { BacksAttempts } from './backsAttempt.ts';
import { BACKS_LEVELS, BACKS_RULES } from './backsJudge.ts';
import { backsModelXml } from './backsModel.ts';
import { ChairAttempts } from './chairAttempt.ts';
import { chairModelXml } from './chairModel.ts';
import { LEVELS, type LevelId, PUSH, type PerLevel, RULES, levelAt } from './judge.ts';
import { MUSCLE_RULE } from './muscles.ts';
import { DUEL_BRAIN, HopAttempts } from './duelAttempt.ts';
import { DUEL_RULES, HOP_LEVELS, HOP_RULES } from './duelJudge.ts';
import { RING, duelModelXml } from './duelModel.ts';
import { type BrainShape, SITTING_BRAIN } from './policy.ts';
import { RACE_BRAIN, RaceAttempts } from './raceAttempt.ts';
import { RACE_LEVELS, RACE_RULES } from './raceJudge.ts';
import { raceModelXml } from './raceModel.ts';
import { ROLL_BRAIN, RollAttempts } from './rollAttempt.ts';
import { ROLL_LEVELS, ROLL_PRACTICE, ROLL_RULES } from './rollJudge.ts';
import { rollModelXml } from './rollModel.ts';
import { TOSS_BRAIN, TossAttempts } from './tossAttempt.ts';
import { TOSS_LEVELS, TOSS_RULES } from './tossJudge.ts';
import { tossModelXml } from './tossModel.ts';

export const EVENT_IDS = ['chair', 'backs', 'race', 'duel', 'roll', 'toss'] as const;
export type EventId = (typeof EVENT_IDS)[number];
/** One person alone, people who help each other, and people who fight each other. */
export const EVENT_GROUPS = { balance: ['chair'], teamwork: ['backs', 'race', 'toss'], duel: ['duel', 'roll'] } as const satisfies Record<string, readonly EventId[]>;

export type Unit = 'seconds' | 'steps' | 'metres' | 'marks';
interface EventInfo {
  brain: BrainShape;
  open: OpenEvent;
  /** What has to be reached at every level: seconds, or whatever `unit` says. */
  goal: PerLevel<number>;
  unit?: PerLevel<Unit>;
  /** Everything that decides what an attempt is worth, as text. */
  rulebook(level: LevelId): string;
}
export const EVENTS: Record<EventId, EventInfo> = {
  chair: {
    brain: SITTING_BRAIN,
    open: (mj) => new ChairAttempts(mj),
    goal: { 1: LEVELS[1].holdSeconds, 2: LEVELS[2].holdSeconds, 3: LEVELS[3].holdSeconds },
    rulebook: (level) => chairModelXml() + MUSCLE_RULE + JSON.stringify([RULES, levelAt(LEVELS, level), levelAt(LEVELS, level).pushes ? PUSH : null]),
  },
  backs: {
    brain: SITTING_BRAIN,
    open: (mj) => new BacksAttempts(mj),
    goal: { 1: BACKS_LEVELS[1].holdSeconds, 2: BACKS_LEVELS[2].holdSeconds, 3: BACKS_LEVELS[3].holdSeconds },
    rulebook: (level) => backsModelXml() + MUSCLE_RULE + JSON.stringify([BACKS_RULES, levelAt(BACKS_LEVELS, level)]),
  },
  race: {
    brain: RACE_BRAIN,
    open: (mj) => new RaceAttempts(mj),
    goal: { 1: RACE_LEVELS[1].goal, 2: RACE_LEVELS[2].goal, 3: RACE_LEVELS[3].goal, 4: RACE_LEVELS[4].goal, 5: RACE_LEVELS[5].goal },
    unit: { 1: 'seconds', 2: 'steps', 3: 'metres', 4: 'metres', 5: 'metres' },
    rulebook: (level) => raceModelXml() + MUSCLE_RULE + JSON.stringify([RACE_RULES, RACE_LEVELS[level]]),
  },
  // The basics, alone. The duels themselves are not an attempt with a goal: see duelAttempt.ts.
  duel: {
    brain: DUEL_BRAIN,
    open: (mj) => new HopAttempts(mj),
    goal: { 1: HOP_LEVELS[1].goal, 2: HOP_LEVELS[2].goal, 3: HOP_LEVELS[3].goal, 4: HOP_LEVELS[4].goal },
    unit: { 1: 'seconds', 2: 'seconds', 3: 'marks', 4: 'marks' },
    rulebook: (level) => duelModelXml(['l']) + MUSCLE_RULE + JSON.stringify([RING, DUEL_RULES, HOP_RULES, levelAt(HOP_LEVELS, level)]),
  },
  // The same here: these are the basics, alone.
  roll: {
    brain: ROLL_BRAIN,
    open: (mj) => new RollAttempts(mj),
    goal: { 1: ROLL_LEVELS[1].goal, 2: ROLL_LEVELS[2].goal, 3: ROLL_LEVELS[3].goal, 4: ROLL_LEVELS[4].goal, 5: ROLL_LEVELS[5].goal },
    rulebook: (level) => rollModelXml([0]) + MUSCLE_RULE + JSON.stringify([ROLL_RULES, ROLL_PRACTICE, levelAt(ROLL_LEVELS, level)]),
  },
  toss: {
    brain: TOSS_BRAIN,
    open: (mj) => new TossAttempts(mj),
    goal: { 1: TOSS_LEVELS[1].hold, 2: TOSS_LEVELS[2].hold, 3: TOSS_LEVELS[3].toss, 4: TOSS_LEVELS[4].hold, 5: TOSS_LEVELS[5].hold },
    unit: { 1: 'seconds', 2: 'seconds', 3: 'metres', 4: 'seconds', 5: 'seconds' },
    rulebook: (level) => tossModelXml() + MUSCLE_RULE + JSON.stringify([TOSS_RULES, levelAt(TOSS_LEVELS, level)]),
  },
};
/** What results are counted in. */
export const unitOf = (event: EventId, level: LevelId): Unit => EVENTS[event].unit?.[level] ?? 'seconds';
