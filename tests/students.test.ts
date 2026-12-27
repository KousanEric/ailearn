// The pages for students must not promise anything that the experiment did not do.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import found from '../findings/step-up-1.json' with { type: 'json' };
import { extremes } from '../src/train/compare.ts';
import type { LiveAi } from '../src/train/exported.ts';
import { blame } from '../src/train/stepUp.ts';
import { SLING } from '../src/ui/slingChart.ts';
import { HABITS, QUESTION, studentWords } from '../src/ui/studentWords.ts';
import { EN, ZH } from '../src/ui/words.ts';

const finals = ['chair-final-human', 'chair-final-human-more'].map((name) => JSON.parse(readFileSync(`experiments/${name}.json`, 'utf8')) as { rooms: string[]; seeds: number[]; hours: number });

test('every habit is a room of the chair final, and every room is a habit', () => {
  for (const final of finals) expect([...final.rooms].sort()).toEqual([...HABITS].sort());
});

test('the numbers written into the texts are the numbers of the experiment', () => {
  const inARoom = finals.reduce((n, f) => n + f.seeds.length, 0);
  const everybody = finals.reduce((n, f) => n + f.seeds.length * f.rooms.length, 0);
  expect(inARoom).toBe(10); // "ten skeletons", "Ten AIs practised in each way", "只有 10 个 AI"
  expect(new Set(finals.map((f) => f.hours)).size).toBe(1); // everybody had the same time limit
  expect(studentWords('en').classText).toContain(`${everybody} AIs`);
  expect(studentWords('zh').classText).toContain(`${everybody} 个 AI`);
});

test('every habit leads to a question, with research about people and something to try, in both languages', () => {
  for (const words of [EN, ZH]) {
    for (const id of HABITS) {
      const item = words.findings.items.find((i) => i.hypothesis === QUESTION[id])!;
      expect(item.question && item.people && item.tryIt).toBeTruthy();
      expect(item.sources.length).toBeGreaterThan(0);
      expect(studentWords(words.code).habits[id]).toMatch(words === ZH ? /。$/ : /\.$/);
    }
  }
});

test('the quickest and the worst of a room: whoever has learned it stops, and is never counted as the worst', () => {
  const ai = (learned: boolean, simHours: number, hold: number): LiveAi => ({ learnedAt: learned ? 7 : null, tests: [{ generation: 7, simHours, median: hold }] }) as unknown as LiveAi;
  expect(extremes([ai(true, 9, 10), ai(true, 3, 4), ai(false, 36, 5), ai(false, 36, 6)])).toEqual({ quickest: 3, worst: 5 });
  expect(extremes([ai(false, 36, 0)])).toEqual({ quickest: null, worst: 0 });
  expect(extremes([ai(true, 1, 10)])).toEqual({ quickest: 1, worst: null });
});

test('the story of the sling says what the test of D-120 has shown, and nothing more', () => {
  const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
  const five = Object.entries(found.passed).filter(([ai]) => SLING.ais.includes(ai)).map(([, ways]) => Object.fromEntries(Object.entries(ways).map(([way, tests]) => [way, sum((tests as number[]).slice(1))])));
  expect(blame(five, 'free-empty')).toBe('a cause'); // the rule that was written down before
  expect([SLING.ais.length, SLING.of]).toEqual([5, 100]); // "these five", "5 个 AI"
  expect(SLING.with[0]).toBe(SLING.without[0]); // both begin at the same moment
  expect(SLING.every * (SLING.with.length - 1)).toBe(120); // "after two hours"
  // "At first they got worse as well. Then, bit by bit, they came back."
  const { without } = SLING;
  expect(Math.min(...without)).toBe(without[1]);
  expect(sum(without.slice(6)) / 3).toBeGreaterThan(sum(without.slice(1, 4)) / 3);
  expect(studentWords('en').sling.text(SLING.with, SLING.of, SLING.every)).toContain('0 of 100 tries worked. After two hours: still 0.');
  expect(studentWords('zh').sling.text(SLING.with, SLING.of, SLING.every)).toContain('100 次里成功 0 次。练了两个小时，还是 0 次。');
  // The table in the decisions was copied by hand from the same files.
  const decisions = readFileSync('docs/DECISIONS.md', 'utf8');
  for (const [ai, ways] of Object.entries(found.passed)) {
    const w = ways as Record<string, number[]>;
    const cell = (way: string): string => (w[way] ? ` ${sum(w[way].slice(1))} ` : ' ');
    expect(decisions).toContain(`| ${ai.replace('-s', ' ').toUpperCase()} | ${w['sling-empty']![0]} |${cell('sling-empty')}|${cell('sling-kept')}|${cell('free-empty')}|${cell('free-kept')}|`);
  }
});

test('whoever reads a table in which the sling came back is told so, in both languages', () => {
  for (const words of [EN, ZH]) expect(Object.keys(words.careful).sort()).toEqual(['duel', 'race', 'roll']);
});
