// All events that can be learned. To add one: a physics model, a judge and a class that plays one attempt.
import type { OpenEvent } from './attempt.ts';
import { BacksAttempts } from './backsAttempt.ts';
import { BACKS_LEVELS, BACKS_RULES } from './backsJudge.ts';
import { backsModelXml } from './backsModel.ts';
import { ChairAttempts } from './chairAttempt.ts';
import { chairModelXml } from './chairModel.ts';
import { LEVELS, type LevelId, PUSH, type PerLevel, RULES, levelAt } from './judge.ts';
import { type BrainShape, SITTING_BRAIN } from './policy.ts';
import { RACE_BRAIN, RaceAttempts } from './raceAttempt.ts';
import { RACE_LEVELS, RACE_RULES } from './raceJudge.ts';
import { raceModelXml } from './raceModel.ts';

export const EVENT_IDS = ['chair', 'backs', 'race'] as const;
export type EventId = (typeof EVENT_IDS)[number];

export type Unit = 'seconds' | 'steps' | 'metres';
interface EventInfo {
  brain: BrainShape;
  open: OpenEvent;
  /** What has to be reached at every level: seconds, or steps or metres where `unit` says so. */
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
    rulebook: (level) => chairModelXml() + JSON.stringify([RULES, levelAt(LEVELS, level), levelAt(LEVELS, level).pushes ? PUSH : null]),
  },
  backs: {
    brain: SITTING_BRAIN,
    open: (mj) => new BacksAttempts(mj),
    goal: { 1: BACKS_LEVELS[1].holdSeconds, 2: BACKS_LEVELS[2].holdSeconds, 3: BACKS_LEVELS[3].holdSeconds },
    rulebook: (level) => backsModelXml() + JSON.stringify([BACKS_RULES, levelAt(BACKS_LEVELS, level)]),
  },
  race: {
    brain: RACE_BRAIN,
    open: (mj) => new RaceAttempts(mj),
    goal: { 1: RACE_LEVELS[1].goal, 2: RACE_LEVELS[2].goal, 3: RACE_LEVELS[3].goal, 4: RACE_LEVELS[4].goal, 5: RACE_LEVELS[5].goal },
    unit: { 1: 'seconds', 2: 'steps', 3: 'metres', 4: 'metres', 5: 'metres' },
    rulebook: (level) => raceModelXml() + JSON.stringify([RACE_RULES, RACE_LEVELS[level]]),
  },
};
/** What results are counted in. */
export const unitOf = (event: EventId, level: LevelId): Unit => EVENTS[event].unit?.[level] ?? 'seconds';
