import { expect, it } from 'vitest';
import { BATTLE_IDS } from '../src/sim/battles.ts';
import { EVENT_GROUPS, EVENT_IDS } from '../src/sim/events.ts';

it('puts every event into exactly one group, and the fights into the duels', () => {
  expect(Object.values(EVENT_GROUPS).flat().sort()).toEqual([...EVENT_IDS].sort());
  expect([...EVENT_GROUPS.duel]).toEqual([...BATTLE_IDS]);
});
