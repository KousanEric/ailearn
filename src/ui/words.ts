// How the pages say things, in English and Chinese. One place, so every page uses the same plain words.
import type { EventId, Unit } from '../sim/events.ts';
import type { LevelId, PerLevel } from '../sim/judge.ts';
import type { Milestone } from '../train/history.ts';
import type { AlgorithmId } from '../train/algorithms/index.ts';

/** A way of practising: first in plain words, then the name the experts use. */
export interface Way {
  name: string;
  short: string;
  full: string;
  sentence: string;
  /** What sets it apart from the rooms next door, in everyday words. */
  differs: string;
}

/** One question the experiment answers, what research on people says about it, and something to try. */
export interface Finding {
  hypothesis: 'H1' | 'H2' | 'H3' | 'H4' | 'H5';
  question: string;
  people: string;
  sources: readonly { text: string; link: string }[];
  tryIt: string;
}
const SOURCES = {
  practice: { text: 'Macnamara et al., 2014', link: 'https://doi.org/10.1177/0956797614535810' },
  mental: { text: 'Toth et al., 2020', link: 'https://doi.org/10.1016/j.psychsport.2020.101672' },
  doubts: { text: 'He et al., 2016', link: 'https://doi.org/10.1371/journal.pcbi.1005023' },
  variety: { text: 'Wu et al., 2014', link: 'https://doi.org/10.1038/nn.3616' },
  feedback: { text: 'Wisniewski et al., 2020', link: 'https://doi.org/10.3389/fpsyg.2019.03087' },
  movement: { text: 'Oppici et al., 2021', link: 'https://doi.org/10.1080/1750984X.2021.1986849' },
  spacing: { text: 'Cepeda et al., 2006', link: 'https://doi.org/10.1037/0033-2909.132.3.354' },
  sleep: { text: 'Wilson & McNaughton, 1994', link: 'https://doi.org/10.1126/science.8036517' },
} as const;

const whole = (n: number): string => n.toLocaleString('en');

/** What is different from event to event. */
export interface EventWords {
  name: string;
  /** "One task for all rooms: ..." */
  task: string;
  levels: PerLevel<{ name: string; goal: string }>;
  result(median: number, goal: string, level: LevelId): string;
  /** "Generation 12: ..." `reached`: whole seconds, or steps or metres. */
  held(reached: number, level: LevelId): string;
  notYet: string;
}

export const EN = {
  code: 'en',
  title: 'AI Sports Day',
  eventPick: 'Event',
  atLevel: (event: string, level: LevelId) => `${event}, level ${level}`,
  /** A result with its unit. */
  amount: (n: number, unit: Unit) => (unit === 'steps' ? `${n.toFixed(0)} steps` : unit === 'metres' ? `${n.toFixed(1)} m` : `${n.toFixed(1)} s`),
  events: {
    chair: {
      name: 'Tipping a chair',
      task: 'tip the chair back 12° or more and hold it for 10 seconds',
      levels: {
        1: { name: 'Level 1: feet on the floor', goal: '10 s at 12° or more' },
        2: { name: 'Level 2: feet in the air', goal: '5 s with both feet off the floor' },
        3: { name: 'Level 3: two gentle pushes', goal: '10 s with both feet off the floor, while somebody pushes twice' },
      },
      result: (median, goal) => `Holds the chair for ${median.toFixed(1)} s, goal ${goal}`,
      held: (seconds) => `first time holding the chair tipped for ${seconds} second${seconds > 1 ? 's' : ''}`,
      notYet: 'It has not held the chair tipped for a full second yet.',
    },
    backs: {
      name: 'Back to back',
      task: 'two people sit on the floor, back against back, and get up together without using their hands. Both must be at least 15 cm off the floor for a second',
      levels: {
        1: { name: 'Level 1: off the floor', goal: '1 s with both bottoms 15 cm off the floor' },
        2: { name: 'Level 2: standing', goal: '3 s with both standing upright' },
        3: { name: 'Level 3: one light, one heavy', goal: '3 s with both standing upright, 54 kg and 66 kg' },
      },
      result: (median, goal) => `Stays up for ${median.toFixed(1)} s, goal ${goal}`,
      held: (seconds) => `first time both stay up for ${seconds} second${seconds > 1 ? 's' : ''}`,
      notYet: 'They have not stayed up for a full second yet.',
    },
    race: {
      name: 'Three-legged race',
      task: 'two people with their inner legs tied together keep standing for 5 seconds. Whoever can do that goes on to walking',
      levels: {
        1: { name: 'Level 1: standing', goal: 'stand for 5 s' },
        2: { name: 'Level 2: steps on the spot', goal: '10 steps in time, on the spot' },
        3: { name: 'Level 3: walk 5 m', goal: '5 m within 15 s' },
        4: { name: 'Level 4: walk 10 m', goal: '10 m within 25 s' },
        5: { name: 'Level 5: the race', goal: '10 m within 15 s' },
      },
      result: (median, goal, level) => (level === 1 ? `They stand for ${median.toFixed(1)} s` : level === 2 ? `They take ${median.toFixed(0)} steps` : `They get ${median.toFixed(1)} m far`) + `, goal: ${goal}`,
      held: (n, level) => (level === 1 ? `first time both stand for ${n} s` : level === 2 ? `first time they take ${n} step${n > 1 ? 's' : ''} together` : `first time both get ${n} m far`),
      notYet: 'They have not got anywhere together yet.',
    },
  } as Record<EventId, EventWords>,
  other: '中文',
  loading: 'Loading',
  notStarted: 'Not started',
  startHint: 'Nobody has practised yet. Press Start training: this browser will train an AI from zero.',
  testingFirst: 'First test',
  generation: (g: number) => `Generation ${g}`,
  success: (p: number) => `Success ${p}%`,
  replaying: (trained: number, shown: number) => `Training has reached generation ${trained}. Showing generation ${shown}.`,
  recordedReplay: (last: number, shown: number) => `This run ends at generation ${last}. Showing generation ${shown}.`,
  attemptNow: (s: number) => `This attempt: ${s.toFixed(1)} s`,
  pushed: (forwards: boolean): string => (forwards ? 'Pushed forwards!' : 'Pushed backwards!'),
  attemptWon: (amount: string) => `This attempt: ${amount}. Goal reached.`,
  /** Two people share the work: the one in the blue cloth, then the one in the white cloth. */
  shares: (a: number) => `Share of the work: ${a}% (blue cloth) and ${100 - a}% (white cloth).`,
  attemptLost: (why: string | null, amount: string) => `This attempt: ${why ?? 'time is up'}. Result: ${amount}.`,
  why: {
    'tipped-over': 'tipped over',
    'left-seat': 'came off the seat',
    'body-on-floor': 'touched the floor',
    'hand-on-chair': 'held on to the chair',
    'foot-hooked-chair': 'hooked the chair with a foot',
    'passed-through': 'went through something solid (void)',
    'numbers-broke': 'simulation error (void)',
    'fell-over': 'fell over',
    'limb-on-floor': 'touched the floor with a hand, an arm or a knee',
    'let-go': 'the arms came apart',
    'backs-apart': 'the backs came apart too early',
    'one-ahead': 'one was up long before the other',
    dragged: 'one ran ahead of the other',
    'left-lane': 'left the lane',
    hopped: 'jumped with both feet',
    slid: 'slid over the floor',
    'band-tore': 'the band tore',
  } as Record<string, string>,
  practice: (attempts: number, hours: number) => `${whole(attempts)} attempts, about ${practiced(hours, 'hours', 'minutes')} of practice`,
  best: (amount: string) => `Best test so far: ${amount}`,
  states: {
    loading: 'Loading',
    ready: 'Paused',
    training: 'Training',
    pausing: 'Pausing',
    finished: 'Learned',
    busy: 'Already training in another tab',
    failed: 'Something went wrong',
  },
  pretrained: 'Pre-trained',
  replay: 'Replay',
  slow: '0.5×',
  start: 'Start training',
  resume: 'Continue training',
  pause: 'Pause',
  newest: 'Show the newest',
  viewOne: 'Close up',
  viewRow: 'Then and now',
  viewClass: 'Whole class',
  classHint: {
    luck: (n: number) => `${n} of the 64 random brains of the next round. All start in the same way.`,
    es: (n: number) => `${n} of the 64 copies that try next. Each has a slightly different brain, and all start in the same way.`,
    groups: (n: number) => `${n} practice tries of this one brain. It varies every movement a little, so no two tries are alike. Everybody in a row starts in the same way.`,
    single: (n: number) => `${n} practice tries of this one brain. It varies every movement a little, so no two tries are alike.`,
  },
  sling: (percent: number) => `A sling carries ${percent}% of their weight. In tests there is no sling.`,
  classNow: (n: number, of: number) => `${n} of ${of} still trying`,
  classOver: (best: string) => `Best result in this class: ${best}. The five with the most points wear orange.`,
  rowHint: 'One AI at different stages of its training. Same start, same moment.',
  here: 'Train in this browser',
  recorded: 'Watch a pre-trained AI',
  intro: 'Everybody here practises the same task. Only the way of practising is different.',
  advanced: 'Advanced',
  close: 'Close',
  workers: 'Processor threads for training',
  save: 'Save power (half the threads)',
  slowMotion: 'Slow motion',
  seed: 'Seed',
  seedHint: 'The same seed always grows the same AI, on any computer.',
  open: 'Open',
  parts: 'Average score per second, newest generation',
  partNames: { alive: 'Still in the game', lift: 'Chair tipped', balance: 'Balance', feetOff: 'Feet off the floor', jerk: 'Jerky movement', effort: 'Effort', light: 'Weight off the bottom', rise: 'Getting up together', backs: 'Back against back', upright: 'Standing upright', level: 'One higher than the other', slip: 'Slipping feet', rhythm: 'In time', step: 'Lifting the feet', speed: 'The right speed', straight: 'Off course', together: 'One ahead of the other' } as Record<string, string>,
  retest: 'Test this brain again',
  retesting: 'Testing',
  retested: (g: number, passed: number, same: boolean | null) =>
    `Generation ${g} again: ${passed} of 20. ` + (same === null ? 'No stored results to compare with.' : same ? 'All 20 results are exactly the same as before.' : 'The results differ from before.'),
  exportJson: 'Export brains',
  exportCsv: 'Export results',
  restart: 'Start over',
  restartAsk: (g: number) => `Delete all ${g} generations of this AI for good?`,
  restartYes: 'Delete and start over',
  restartNo: 'Keep it',
  unsaved: 'This browser does not allow saving. Progress is lost when the page closes.',
  ways: {
    luck: {
      name: 'Pure luck',
      short: 'control group',
      full: 'random search, no learning',
      sentence: 'Learns nothing. Draws 64 new random brains every round and keeps the luckiest one.',
      differs: 'Unlike all other rooms, it never builds on what it has. Whoever cannot beat this room has not learned anything.',
    },
    es: {
      name: 'Keep what worked',
      short: 'ES',
      full: 'Evolution Strategies',
      sentence: '64 slightly different copies each try once. The next brain leans towards the better half.',
      differs: 'Unlike “Pure luck”, it builds on what it had. Unlike all other rooms, it only sees the final score and never asks which movement earned it.',
    },
    grpo: {
      name: 'Compare with others',
      short: 'GRPO',
      full: 'Group Relative Policy Optimization',
      sentence: 'Tries 8 times from the same start, then does more of what it did in the better tries.',
      differs: 'The twin of “With a coach”: same tries, same small steps, only the judge is different. Here a try is judged as a whole. If it did worse than the others, even three perfect seconds at the start count as bad.',
    },
    ppo: {
      name: 'With a coach',
      short: 'PPO',
      full: 'Proximal Policy Optimization',
      sentence: 'After every round of tries, a coach goes through each movement: did it make things better or worse?',
      differs: 'Unlike “Keep what worked”, it does not stop at the final score: every movement is judged by itself. Even in a bad try, three perfect seconds at the start can earn praise. It learns from a try once and then forgets it.',
    },
    td3: {
      name: 'Think twice',
      short: 'TD3',
      full: 'Twin Delayed Deep Deterministic Policy Gradient',
      sentence: 'Keeps a notebook and two coaches. The coaches study twice before it changes any habit.',
      differs: 'A cousin of “With a notebook”: same notebook, same number of coaches. But it settles on one best movement for every situation, gets no extra credit for trying different things, and changes its habits only half as often.',
    },
    sac: {
      name: 'With a notebook',
      short: 'SAC',
      full: 'Soft Actor-Critic',
      sentence: 'Writes every moment down and keeps studying old pages, with two coaches. Trying different things earns extra credit.',
      differs: 'Like “With a coach”, it has somebody who judges every movement. But that room learns from its tries once and then forgets them. This one goes back to the same fall dozens of times.',
    },
    mbpo: {
      name: 'In its head',
      short: 'MBPO',
      full: 'Model-Based Policy Optimization',
      sentence: 'Learns to predict what will happen next. Then it also practises short moments in its imagination.',
      differs: 'It studies like “With a notebook”. But only a quarter of what it studies really happened. It imagined the rest, a tenth of a second at a time.',
    },
  } as Record<AlgorithmId, Way>,
  milestone: (m: Milestone, event: EventWords, level: LevelId): string => {
    const at = `Generation ${m.generation}: `;
    if (m.kind === 'held') return `${at}${event.held(m.seconds, level)}`;
    if (m.kind === 'passed') return `${at}succeeded in ${m.passed} of ${m.of} tests`;
    return `${at}${m.passed} of ${m.of} on starts it had never seen. ${m.learned ? `It has learned level ${level}.` : 'Not enough yet: it needs 80.'}`;
  },
  stuck: (n: number) => `No progress for ${n} generations.`,
  curve: {
    first: 'generation 0',
    tip: (g: number, passed: number, of: number, median: string) => `Generation ${g}: ${passed} of ${of}, median ${median}`,
    exam: (passed: number, of: number) => `Exam: ${passed} of ${of} new starts`,
    label: (trained: number, passed: number, of: number) => `Success rate over ${trained} generations. Latest test: ${passed} of ${of}.`,
  },
  rooms: {
    title: 'What is the best way to practise?',
    intro: (task: string) => `One task for all rooms: ${task}. Same body, same first brains, same hours of practice. Only the way of practising is different.`,
    live: 'Training live.',
    asOf: (minutes: number) => `Training on GitHub's computers, as of ${minutes} min ago.`,
    finished: 'Training finished.',
    stopped: 'Training stopped.',
    attempts: (n: number) => `${whole(n)} attempts so far.`,
    nobody: 'Nobody practises here yet.',
    learned: (n: number, of: number) => `${n} of ${of} have learned it.`,
    practised: (h: number, of: number) => `Practised ${h.toFixed(1)} of ${of} hours.`,
    over: 'Practice is over.',
    watch: 'Watch this AI up close',
    noConnection: 'No connection to the trainer.',
    trainOne: 'Train one yourself',
    axis: (h: string) => `${h} h of practice`,
    note: 'The number below each AI is its result, the middle one of 20 tests that are the same for everybody. You see its latest test, exactly as it was simulated. Thin lines: single AIs. Thick line: the room\'s average. Dashed line: pure luck, the control group, which learns nothing.',
  },
  standings: {
    title: 'Who is ahead?',
    final: 'Who learned it best?',
    early: 'Still practising, so this can change.',
    rule: 'First counts how many AIs have learned it, then how soon.',
    way: 'Way of practising',
    learned: 'Learned it',
    hours: 'Typically after',
    after: (h: number) => `${h.toFixed(1)} h`,
    none: 'not yet half',
    yes: 'learned it',
    open: 'still practising',
    no: 'time is up',
  },
  findings: {
    title: 'What can people learn from this?',
    intro: 'An AI is not a student, and what helps it may not help you. But here everything except one habit is equal, which is impossible with people. For every question we also looked up what research on people says.',
    ais: 'The AIs',
    people: 'People',
    tryIt: 'Try it',
    open: (done: number, of: number) => `No answer yet. ${done} of ${of} AIs have finished practising.`,
    luck: (n: number, of: number) => (n === of ? `All ${of} ways of learning clearly beat pure luck.` : n === 0 ? 'No way of learning clearly beat pure luck here.' : `${n} of the ${of} ways of learning clearly beat pure luck.`),
    sooner: (a: string, b: string, won: number, of: number) => `Yes, clearly. "${a}" learned it sooner than "${b}" in ${won} of ${of} pairs of AIs.`,
    longer: (a: string, b: string, won: number, of: number) => `Partly. Neither room clearly learned it sooner, but "${a}" got further than "${b}" in ${won} of ${of} pairs of AIs.`,
    other: (a: string, b: string, won: number, of: number) => `No, the other way round: "${b}" did better than "${a}" in ${won} of ${of} pairs of AIs.`,
    none: (a: string, b: string) => `No clear difference between "${a}" and "${b}" in this task.`,
    rule: 'We only say "clearly" if at least 23 of 25 pairs agree. By pure luck that happens in about 3 of 100 cases.',
    items: [
      {
        hypothesis: 'H1',
        question: 'Is practice more than luck?',
        people: 'In sports, the amount of serious practice explains about 18% of the differences between people. That is a lot for one habit, but most of the difference has other reasons.',
        sources: [SOURCES.practice],
        tryIt: 'Do not only count hours. After every practice, write down one thing you will do differently next time.',
      },
      {
        hypothesis: 'H2',
        question: 'Does it help when somebody judges every step, not only the final score?',
        people: 'Feedback helps students, and it helps more the more information it carries (435 studies, over 61,000 learners). Beginners learn a movement better when they hear what to change than when they only hear the result.',
        sources: [SOURCES.feedback, SOURCES.movement],
        tryIt: 'Film yourself or ask a friend: which second went wrong, and what should I change? Then keep the good seconds.',
      },
      {
        hypothesis: 'H3',
        question: 'Should you go back to old tries?',
        people: 'Coming back to something after a break beats cramming: a review of 317 experiments. And while rats sleep, their brains replay what they did that day.',
        sources: [SOURCES.spacing, SOURCES.sleep],
        tryIt: 'Keep a notebook of your mistakes, and open it again next week.',
      },
      {
        hypothesis: 'H4',
        question: 'Does it help to practise in your head?',
        people: 'Yes: imagining a movement without moving makes people better at it, in a review of 37 studies.',
        sources: [SOURCES.mental],
        tryIt: 'Before your next free throw or vocabulary test, close your eyes and go through it once, second by second.',
      },
      {
        hypothesis: 'H5',
        question: 'Try many ways, or settle on one early?',
        people: 'People whose movements vary more at the start learned a new movement faster in one well-known study. A later one found no such rule. Nobody knows for sure yet.',
        sources: [SOURCES.variety, SOURCES.doubts],
        tryIt: 'New at something? Change one small thing each time and watch what happens. Settle on one way later.',
      },
    ] as readonly Finding[],
  },
  safety: 'Simulation only. Do not try this yourself.',
};
export type Words = typeof EN;

export const ZH: Words = {
  code: 'zh',
  title: 'AI 校园运动会',
  eventPick: '项目',
  atLevel: (event, level) => `${event}，第 ${level} 关`,
  amount: (n, unit) => (unit === 'steps' ? `${n.toFixed(0)} 步` : unit === 'metres' ? `${n.toFixed(1)} 米` : `${n.toFixed(1)} 秒`),
  events: {
    chair: {
      name: '翘椅子',
      task: '把椅子向后翘起至少 12°，保持 10 秒',
      levels: {
        1: { name: '第 1 关：脚踩地', goal: '10 秒（倾斜 12° 以上）' },
        2: { name: '第 2 关：脚离地', goal: '5 秒（双脚离地）' },
        3: { name: '第 3 关：轻推两下', goal: '10 秒（双脚离地，中途被推两下）' },
      },
      result: (median, goal) => `本代 ${median.toFixed(1)} 秒，目标 ${goal}`,
      held: (seconds) => `第一次翘着撑过 ${seconds} 秒`,
      notYet: '还没有翘着撑满过 1 秒。',
    },
    backs: {
      name: '背靠背起立',
      task: '两人背靠背坐在地上，不用手撑，一起站起来。两人都要离地至少 15 厘米，保持 1 秒',
      levels: {
        1: { name: '第 1 关：离地', goal: '1 秒（两人臀部都离地 15 厘米）' },
        2: { name: '第 2 关：站直', goal: '3 秒（两人都站直）' },
        3: { name: '第 3 关：一轻一重', goal: '3 秒（两人都站直，54 公斤对 66 公斤）' },
      },
      result: (median, goal) => `本代 ${median.toFixed(1)} 秒，目标 ${goal}`,
      held: (seconds) => `两人第一次一起撑过 ${seconds} 秒`,
      notYet: '两人还没有一起离地撑满过 1 秒。',
    },
    race: {
      name: '两人三足',
      task: '两人把内侧的小腿绑在一起，先站稳 5 秒。学会的人接着学走路',
      levels: {
        1: { name: '第 1 关：站稳', goal: '站稳 5 秒' },
        2: { name: '第 2 关：原地踏步', goal: '原地踏 10 步，两人同步' },
        3: { name: '第 3 关：走 5 米', goal: '15 秒内走完 5 米' },
        4: { name: '第 4 关：走 10 米', goal: '25 秒内走完 10 米' },
        5: { name: '第 5 关：比赛', goal: '15 秒内跑完 10 米' },
      },
      result: (median, goal, level) => (level === 1 ? `本代站了 ${median.toFixed(1)} 秒` : level === 2 ? `本代踏了 ${median.toFixed(0)} 步` : `本代走了 ${median.toFixed(1)} 米`) + `，目标：${goal}`,
      held: (n, level) => (level === 1 ? `两人第一次站满 ${n} 秒` : level === 2 ? `两人第一次一起踏出 ${n} 步` : `两人第一次一起走到 ${n} 米`),
      notYet: '两人还没有一起做到过。',
    },
  },
  other: 'English',
  loading: '加载中',
  notStarted: '还没开始',
  startHint: '还没有 AI 练过。点「开始训练」，就在这个浏览器里从零训练一个 AI。',
  testingFirst: '第一次测试',
  generation: (g) => `第 ${g} 代`,
  success: (p) => `完成度 ${p}%`,
  replaying: (trained, shown) => `训练到第 ${trained} 代，正在播放第 ${shown} 代。`,
  recordedReplay: (last, shown) => `这份记录到第 ${last} 代为止，正在播放第 ${shown} 代。`,
  attemptNow: (s) => `这次尝试：${s.toFixed(1)} 秒`,
  pushed: (forwards) => (forwards ? '向前推了一下！' : '向后推了一下！'),
  attemptWon: (amount) => `这次尝试：${amount}，达到目标。`,
  shares: (a) => `出力占比：蓝布 ${a}%，白布 ${100 - a}%。`,
  attemptLost: (why, amount) => `这次尝试：${why ?? '时间到'}。成绩：${amount}。`,
  why: {
    'tipped-over': '翻倒了',
    'left-seat': '离开了座位',
    'body-on-floor': '身体碰到地面',
    'hand-on-chair': '用手撑椅子',
    'foot-hooked-chair': '用脚勾椅子',
    'passed-through': '穿过了实物（作废）',
    'numbers-broke': '模拟出错（作废）',
    'fell-over': '摔倒了',
    'limb-on-floor': '手、手臂或膝盖碰到了地面',
    'let-go': '手臂松开了',
    'backs-apart': '背部太早分开',
    'one-ahead': '一个人先起来了，另一个没跟上',
    dragged: '一个人跑在前面，把另一个人拖着走',
    'left-lane': '跑出了跑道',
    hopped: '双脚跳了起来',
    slid: '脚在地上滑行',
    'band-tore': '绑带断了',
  },
  practice: (attempts, hours) => `累计尝试 ${whole(attempts)} 次，相当于练了约 ${practiced(hours, '小时', '分钟')}`,
  best: (amount) => `历史最好：${amount}`,
  states: { loading: '加载中', ready: '已暂停', training: '训练中', pausing: '正在暂停', finished: '学会了', busy: '另一个标签页正在训练它', failed: '出错了' },
  pretrained: '预训练',
  replay: '回放',
  slow: '0.5×',
  start: '开始训练',
  resume: '继续训练',
  pause: '暂停',
  newest: '看最新一代',
  viewOne: '近看',
  viewRow: '从前和现在',
  viewClass: '全班',
  classHint: {
    luck: (n) => `下一轮 64 个随机大脑中的 ${n} 个，大家的起始姿势相同。`,
    es: (n) => `接下来要尝试的 64 个分身中的 ${n} 个。每个的大脑都略有不同，起始姿势相同。`,
    groups: (n) => `同一个大脑的 ${n} 次练习。每个动作都会随机变化一点，所以没有两次是一样的。同一排的起始姿势相同。`,
    single: (n) => `同一个大脑的 ${n} 次练习。每个动作都会随机变化一点，所以没有两次是一样的。`,
  },
  sling: (percent) => `吊绳托着他们 ${percent}% 的体重，测试时没有吊绳。`,
  classNow: (n: number, of: number) => `${of} 个里还有 ${n} 个在尝试`,
  classOver: (best) => `这一班最好的成绩是 ${best}。得分最高的 5 个换上橙色号码布。`,
  rowHint: '同一个 AI 在不同阶段的样子：同样的开局，同时开始。',
  here: '在这个浏览器里训练',
  recorded: '看训练好的 AI',
  intro: '大家练的是同一个动作，不同的只有练习方法。',
  advanced: '高级',
  close: '关闭',
  workers: '用于训练的处理器线程数',
  save: '省电模式（线程减半）',
  slowMotion: '慢放',
  seed: '种子',
  seedHint: '同一个种子，在任何电脑上都会练出同一个 AI。',
  open: '打开',
  parts: '最新一代每秒的平均得分',
  partNames: { alive: '还在坚持', lift: '椅子翘起', balance: '平衡', feetOff: '双脚离地', jerk: '动作抖动', effort: '费力', light: '臀部减轻负担', rise: '一起起身', backs: '背靠着背', upright: '站直', level: '一高一低', slip: '脚底打滑', rhythm: '踩准拍子', step: '抬脚', speed: '速度合适', straight: '走歪', together: '一前一后' },
  retest: '重新测试这个 AI',
  retesting: '测试中',
  retested: (g, passed, same) => `第 ${g} 代重新测试：20 次成功 ${passed} 次。` + (same === null ? '没有旧记录可以比较。' : same ? '20 次结果和原记录完全一致。' : '结果和原记录不一致。'),
  exportJson: '导出大脑',
  exportCsv: '导出成绩',
  restart: '重新开始',
  restartAsk: (g) => `要永久删除这个 AI 的全部 ${g} 代记录吗？`,
  restartYes: '删除并重新开始',
  restartNo: '保留',
  unsaved: '这个浏览器不允许保存，关闭页面后进度会丢失。',
  ways: {
    luck: { name: '纯靠运气', short: '对照组', full: '随机搜索，不学习', sentence: '什么都不学。每轮随机试 64 个新大脑，留下运气最好的。', differs: '和其他房间都不同：它从不在原有的基础上改进。谁赢不了这间，就等于什么都没学到。' },
    es: { name: '留下好的', short: 'ES', full: '进化策略', sentence: '64 个略有不同的分身各试一次，下一个大脑向较好的一半靠拢。', differs: '和「纯靠运气」不同，它会在原有的基础上改进。和其他房间不同，它只看最后总分，从不问是哪个动作得的分。' },
    grpo: { name: '和别人比', short: 'GRPO', full: '组内相对策略优化', sentence: '从同一个起点试 8 次，以后多做较好那几次里的动作。', differs: '和「有教练」是双胞胎：试法一样，步子一样小，只有打分的人不同。这里整次一起算：只要这次不如别的几次，连开头完美的三秒也算差。' },
    ppo: { name: '有教练', short: 'PPO', full: '近端策略优化', sentence: '每轮练完，教练逐个动作点评：这一下让情况变好还是变坏？', differs: '和「留下好的」不同，它不只看最后总分，而是逐个动作点评：哪怕整次很糟，开头完美的三秒也能受表扬。每次尝试只学一遍，学完就忘。' },
    td3: { name: '三思而行', short: 'TD3', full: '双延迟深度确定性策略梯度', sentence: '有笔记本和两位教练。教练学两次，它才改一次习惯。', differs: '是「记笔记」的表亲：笔记本一样，教练人数一样。但它对每种情况只认准一个最好的动作，尝试不同做法没有加分，改习惯的次数也只有一半。' },
    sac: { name: '记笔记', short: 'SAC', full: '柔性演员-评论家', sentence: '把每一刻都记下来，反复翻看旧笔记，还有两位教练。尝试不同做法有额外加分。', differs: '和「有教练」一样，每个动作都有人点评。但那间学完一轮就忘掉，这间会把同一次摔倒翻出来看几十遍。' },
    mbpo: { name: '在脑中练', short: 'MBPO', full: '基于模型的策略优化', sentence: '先学会预测接下来会发生什么，再在想象里多练一些短短的片段。', differs: '学习方法和「记笔记」一样。但它看的内容只有四分之一真的发生过，其余是它自己想象出来的，每次只想象十分之一秒。' },
  },
  milestone: (m, event, level) => {
    const at = `第 ${m.generation} 代：`;
    if (m.kind === 'held') return `${at}${event.held(m.seconds, level)}`;
    if (m.kind === 'passed') return `${at}${m.of} 次里成功了 ${m.passed} 次`;
    return `${at}${m.of} 个没见过的开局里成功 ${m.passed} 次。${m.learned ? `第 ${level} 关学会了。` : '还不够，需要 80 次。'}`;
  },
  stuck: (n) => `已经 ${n} 代没有进步了。`,
  curve: {
    first: '第 0 代',
    tip: (g, passed, of, median) => `第 ${g} 代：${of} 次成功 ${passed} 次，中位数 ${median}`,
    exam: (passed, of) => `考试：${of} 个新开局成功 ${passed} 次`,
    label: (trained, passed, of) => `${trained} 代的完成度曲线。最近一次测试：${of} 次成功 ${passed} 次。`,
  },
  rooms: {
    title: '怎样练习最好？',
    intro: (task) => `所有房间同一个任务：${task}。身体一样，起始大脑一样，练习时间一样，只有练习方法不同。`,
    live: '正在训练。',
    asOf: (minutes) => `正在 GitHub 的机器上训练，这是 ${minutes} 分钟前的进度。`,
    finished: '训练结束。',
    stopped: '训练已停止。',
    attempts: (n) => `已经尝试 ${whole(n)} 次。`,
    nobody: '这里还没有人练习。',
    learned: (n, of) => `${of} 个里有 ${n} 个学会了。`,
    practised: (h, of) => `练了 ${h.toFixed(1)} 小时，共 ${of} 小时。`,
    over: '练习时间用完了。',
    watch: '近看这个 AI',
    noConnection: '连不上训练程序。',
    trainOne: '自己训练一个',
    axis: (h) => `练习 ${h} 小时`,
    note: 'AI 下方的数字是它的成绩，取 20 次测试的中间值，所有 AI 的测试完全相同。画面是它最近一次测试的真实模拟。细线是每个 AI，粗线是整间房的平均。虚线是对照组「纯靠运气」，它什么都不学。',
  },
  standings: {
    title: '现在谁领先？',
    final: '谁学得最好？',
    early: '还在练习，排名会变。',
    rule: '先比学会的个数，再比学会得有多快。',
    way: '练习方法',
    learned: '学会了几个',
    hours: '一般要练',
    after: (h) => `${h.toFixed(1)} 小时`,
    none: '学会的不到一半',
    yes: '学会了',
    open: '还在练',
    no: '时间用完',
  },
  findings: {
    title: '人能从中学到什么？',
    intro: 'AI 不是学生，对它有用的方法，对你不一定有用。但在这里，除了一个习惯，其他条件全都一样，这在人身上做不到。每个问题我们也查了关于人的研究。',
    ais: 'AI 的答案',
    people: '关于人的研究',
    tryIt: '试试看',
    open: (done, of) => `还没有答案。${of} 个 AI 里有 ${done} 个练完了。`,
    luck: (n, of) => (n === of ? `${of} 种学习方法都明显胜过纯靠运气。` : n === 0 ? '在这里，没有一种学习方法明显胜过运气。' : `${of} 种学习方法里，有 ${n} 种明显胜过纯靠运气。`),
    sooner: (a, b, won, of) => `是，很明显。${of} 对 AI 里，有 ${won} 对是“${a}”比“${b}”先学会。`,
    longer: (a, b, won, of) => `部分是。谁先学会看不出明显差别，但 ${of} 对 AI 里，有 ${won} 对是“${a}”比“${b}”成绩更好。`,
    other: (a, b, won, of) => `不是，正好相反：${of} 对 AI 里，有 ${won} 对是“${b}”比“${a}”做得好。`,
    none: (a, b) => `在这个任务里，“${a}”和“${b}”没有明显差别。`,
    rule: '25 对里至少有 23 对一致，我们才说“明显”。纯靠运气出现这种情况的机会，大约是 100 次里 3 次。',
    items: [
      { hypothesis: 'H1', question: '练习比碰运气强吗？', people: '在体育里，认真练习的多少大约能解释人与人之间 18% 的差别。对一个习惯来说已经很多，但大部分差别另有原因。', sources: [SOURCES.practice], tryIt: '别只数练了几小时。每次练完写下一件事：下次要改哪里。' },
      { hypothesis: 'H2', question: '有人点评每一步，比只看总分强吗？', people: '反馈能帮助学生，而且信息越具体，帮助越大（435 项研究，6.1 万多名学习者）。初学者听到“该怎么改”，比只听到结果学得更好。', sources: [SOURCES.feedback, SOURCES.movement], tryIt: '把自己拍下来，或请朋友看：哪一秒出了错？该怎么改？做得好的那几秒要保留。' },
      { hypothesis: 'H3', question: '要不要回头看以前的尝试？', people: '隔一段时间再复习，胜过临时抱佛脚：这是一篇汇总了 317 个实验的综述。老鼠睡觉时，大脑也会重放当天的经历。', sources: [SOURCES.spacing, SOURCES.sleep], tryIt: '准备一本错题本，下星期再翻开看一遍。' },
      { hypothesis: 'H4', question: '在脑子里练，有用吗？', people: '有用：一篇汇总了 37 项研究的综述发现，只在脑中想象动作、身体不动，也能让人做得更好。', sources: [SOURCES.mental], tryIt: '下次罚球或听写之前，闭上眼睛，一秒一秒地在脑子里过一遍。' },
      { hypothesis: 'H5', question: '多试几种做法，还是早早认准一种？', people: '一项著名研究发现，一开始动作变化较多的人学得更快。后来另一项研究没有发现这种规律，目前还没有定论。', sources: [SOURCES.variety, SOURCES.doubts], tryIt: '刚开始学什么东西？每次只改一个小地方，看看会怎样。以后再固定下来。' },
    ],
  },
  safety: '模拟演示，请勿模仿。',
};

function practiced(hours: number, h: string, m: string): string {
  const minutes = Math.round(hours * 60);
  return hours < 1 ? `${minutes} ${minutes === 1 ? m.replace(/s$/, '') : m}` : `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} ${h}`;
}
