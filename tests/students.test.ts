// The pages for students must not promise anything that the experiment did not do.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { extremes } from '../src/train/compare.ts';
import type { LiveAi } from '../src/train/exported.ts';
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
