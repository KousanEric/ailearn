// All events that can be learned. To add one: a physics model, a judge and a class that plays one attempt.
import type { OpenEvent } from './attempt.ts';
import { BacksAttempts } from './backsAttempt.ts';
import { BACKS_LEVELS, BACKS_RULES } from './backsJudge.ts';
import { backsModelXml } from './backsModel.ts';
import { ChairAttempts } from './chairAttempt.ts';
import { chairModelXml } from './chairModel.ts';
import { LEVELS, type LevelId, PUSH, RULES } from './judge.ts';

export const EVENT_IDS = ['chair', 'backs'] as const;
export type EventId = (typeof EVENT_IDS)[number];

interface EventInfo {
  open: OpenEvent;
  /** Seconds to hold at every level. */
  goal: Readonly<Record<LevelId, number>>;
  /** Everything that decides what an attempt is worth, as text. */
  rulebook(level: LevelId): string;
}
export const EVENTS: Record<EventId, EventInfo> = {
  chair: {
    open: (mj) => new ChairAttempts(mj),
    goal: { 1: LEVELS[1].holdSeconds, 2: LEVELS[2].holdSeconds, 3: LEVELS[3].holdSeconds },
    rulebook: (level) => chairModelXml() + JSON.stringify([RULES, LEVELS[level], LEVELS[level].pushes ? PUSH : null]),
  },
  backs: {
    open: (mj) => new BacksAttempts(mj),
    goal: { 1: BACKS_LEVELS[1].holdSeconds, 2: BACKS_LEVELS[2].holdSeconds, 3: BACKS_LEVELS[3].holdSeconds },
    rulebook: (level) => backsModelXml() + JSON.stringify([BACKS_RULES, BACKS_LEVELS[level]]),
  },
};
