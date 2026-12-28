// The pages for students must not promise anything that the experiment did not do.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import later from '../findings/after-matches-1.json' with { type: 'json' };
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

/** All numbers in a text, sorted: both languages have to name the same ones. */
const numbers = (text: string): number[] => (text.match(/\d+(\.\d+)?/g) ?? []).map(Number).sort((a, b) => a - b);

test('what the pages say about the toss and about the race is what stands in the record', () => {
  const decisions = readFileSync('docs/DECISIONS.md', 'utf8');
  const entry = (n: number): string => decisions.split(`**D-${n} `)[1]!.split(/\n\*\*D-/)[0]!;
  const toss = [EN, ZH].map((w) => numbers(w.events.toss.alone!.found));
  expect(toss[0]).toEqual([66, 82, 100, 100, 123, 800]);
  expect(toss[1]).toEqual(toss[0]);
  for (const said of ['PPO 123 has passed it after 89 hours, with 82 of 100 in the exam', 'on 800 new starts it passed 530, that is 66 of 100']) expect(entry(126)).toContain(said);
  expect(Math.round((530 / 800) * 100)).toBe(66);
  const race = [EN, ZH].map((w) => numbers(w.careful.race!));
  expect(race[0]).toEqual([2, 5, 11, 24, 45, 60]);
  expect(race[1]).toEqual(race[0]);
  expect(entry(125)).toContain('11 of 24 AIs had got further');
  const hours = [...entry(125).matchAll(/^\| (\d) \| ([\d.]+) \| ([\d.]+) \|$/gm)].map((m) => [Number(m[2]), Number(m[3])] as const);
  const mean = (i: 0 | 1): number => hours.reduce((sum, h) => sum + h[i], 0) / hours.length;
  expect([hours.length, mean(0).toFixed(1), mean(1).toFixed(1)]).toEqual([5, '44.5', '59.9']);
});

test('what the league pages say about the basics after a day of matches is what was measured', () => {
  const row = (ai: string): number[] => later.find((x) => x.ai === ai)!.passed;
  expect(later.every((x) => x.tries === 40 && x.hours.join() === '0,1,3,8,24')).toBe(true);
  for (const w of [EN, ZH]) {
    const { duel, roll } = w.league.basicsLater;
    const said = (text: string): number[] => numbers(text.replace(/(PPO|SAC) \d+|TD3/g, ''));
    const [sac, ppo, other] = [row('sac-s131'), row('ppo-s121'), row('ppo-s123')];
    const one = w === ZH ? [1] : []; // "one hour" is a word in English
    expect(said(duel!)).toEqual([...one, 40, sac[0]!, sac[1]!, ppo[0]!, ppo[4]!, other[0]!, other[4]!].sort((a, b) => a - b));
    const log = row('sac-s111');
    expect(said(roll!)).toEqual([...one, 40, 40, log[0]!, log[1]!, log[4]!].sort((a, b) => a - b));
  }
  expect([row('ppo-s111')[4], row('ppo-s112')[4]]).toEqual([40, 40]);
  for (const ai of ['td3-s111', 'td3-s112']) expect(row(ai)[1]! > 30 && row(ai)[3] === 0).toBe(true); // "a few hours longer"
  // The table in the decisions says the same.
  const decisions = readFileSync('docs/DECISIONS.md', 'utf8');
  for (const { event, ai, passed } of later) expect(decisions).toContain(`| ${ai.replace('-s', ' ').toUpperCase()} | ${event === 'roll' ? 'the log' : 'hopping'} | ${passed.join(' | ')} |`);
});

test('whoever reads a table in which the sling came back is told so, in both languages', () => {
  for (const words of [EN, ZH]) expect(Object.keys(words.careful).sort()).toEqual(['duel', 'race', 'roll']);
});
