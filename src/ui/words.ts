// How the pages say things, in English and Chinese. One place, so every page uses the same plain words.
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

const whole = (n: number): string => n.toLocaleString('en');

export const EN = {
  code: 'en',
  title: 'AI Sports Day',
  event: 'Tipping a chair, level 1',
  other: '中文',
  loading: 'Loading',
  notStarted: 'Not started',
  startHint: 'Nobody has practised yet. Press Start training: this browser will train an AI from zero.',
  testingFirst: 'First test',
  generation: (g: number) => `Generation ${g}`,
  success: (p: number) => `Success ${p}%`,
  result: (median: number, deg: number) => `Holds the chair for ${median.toFixed(1)} s, goal 10 s at ${deg}° or more`,
  replaying: (trained: number, shown: number) => `Training has reached generation ${trained}. Showing generation ${shown}.`,
  recordedReplay: (last: number, shown: number) => `This run ends at generation ${last}. Showing generation ${shown}.`,
  attemptNow: (s: number) => `This attempt: ${s.toFixed(1)} s`,
  attemptWon: (s: number) => `This attempt: held for ${s.toFixed(1)} s. Goal reached.`,
  attemptLost: (why: string | null, s: number) => `This attempt: ${why ?? 'time is up'}. Longest hold ${s.toFixed(1)} s.`,
  why: {
    'tipped-over': 'tipped over',
    'left-seat': 'came off the seat',
    'body-on-floor': 'touched the floor',
    'hand-on-chair': 'held on to the chair',
    'foot-hooked-chair': 'hooked the chair with a foot',
    'passed-through': 'went through something solid (void)',
    'numbers-broke': 'simulation error (void)',
  } as Record<string, string>,
  practice: (attempts: number, hours: number) => `${whole(attempts)} attempts, about ${practiced(hours, 'hours', 'minutes')} of practice`,
  best: (s: number) => `Best test so far: ${s.toFixed(1)} s`,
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
  viewOne: 'One figure',
  viewRow: 'Then and now',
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
  partNames: { alive: 'Still in the game', lift: 'Chair tipped', balance: 'Balance', feetOff: 'Feet off the floor', jerk: 'Jerky movement', effort: 'Effort' } as Record<string, string>,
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
      differs: 'Unlike room 1, it builds on what it had. Unlike rooms 3 to 5, it only sees the final score and never asks which movement earned it.',
    },
    grpo: {
      name: 'Compare with others',
      short: 'GRPO',
      full: 'Group Relative Policy Optimization',
      sentence: 'Tries 8 times from the same start, then does more of what it did in the better tries.',
      differs: 'The twin of room 4: same tries, same small steps, only the judge is different. Here a try is judged as a whole. If it did worse than the others, even three perfect seconds at the start count as bad.',
    },
    ppo: {
      name: 'With a coach',
      short: 'PPO',
      full: 'Proximal Policy Optimization',
      sentence: 'After every round of tries, a coach goes through each movement: did it make things better or worse?',
      differs: 'The twin of room 3: same tries, same small steps, only the judge is different. Here every movement is judged by itself. Even in a bad try, three perfect seconds at the start can earn praise.',
    },
    sac: {
      name: 'With a notebook',
      short: 'SAC',
      full: 'Soft Actor-Critic',
      sentence: 'Writes every moment down and keeps studying old pages, with two coaches. Trying different things earns extra credit.',
      differs: 'It has coaches like room 4. But rooms 3 and 4 learn from their tries once and then forget them. This room goes back to the same fall dozens of times.',
    },
  } as Record<AlgorithmId, Way>,
  milestone: (m: Milestone): string => {
    const at = `Generation ${m.generation}: `;
    if (m.kind === 'held') return `${at}first time holding the chair tipped for ${m.seconds} second${m.seconds > 1 ? 's' : ''}`;
    if (m.kind === 'passed') return `${at}succeeded in ${m.passed} of ${m.of} tests`;
    return `${at}${m.passed} of ${m.of} on starts it had never seen. ${m.learned ? 'It has learned level 1.' : 'Not enough yet: it needs 80.'}`;
  },
  noMilestone: 'It has not held the chair tipped for a full second yet.',
  stuck: (n: number) => `No progress for ${n} generations.`,
  curve: {
    first: 'generation 0',
    tip: (g: number, passed: number, of: number, median: number) => `Generation ${g}: ${passed} of ${of}, median ${median.toFixed(1)} s`,
    exam: (passed: number, of: number) => `Exam: ${passed} of ${of} new starts`,
    label: (trained: number, passed: number, of: number) => `Success rate over ${trained} generations. Latest test: ${passed} of ${of}.`,
  },
  safety: 'Simulation only. Do not try this yourself.',
};
export type Words = typeof EN;

export const ZH: Words = {
  code: 'zh',
  title: 'AI 校园运动会',
  event: '翘椅子，第 1 关',
  other: 'English',
  loading: '加载中',
  notStarted: '还没开始',
  startHint: '还没有 AI 练过。点「开始训练」，就在这个浏览器里从零训练一个 AI。',
  testingFirst: '第一次测试',
  generation: (g) => `第 ${g} 代`,
  success: (p) => `完成度 ${p}%`,
  result: (median, deg) => `本代 ${median.toFixed(1)} 秒，目标 10 秒（倾斜 ${deg}° 以上）`,
  replaying: (trained, shown) => `训练到第 ${trained} 代，正在播放第 ${shown} 代。`,
  recordedReplay: (last, shown) => `这份记录到第 ${last} 代为止，正在播放第 ${shown} 代。`,
  attemptNow: (s) => `这次尝试：${s.toFixed(1)} 秒`,
  attemptWon: (s) => `这次尝试：撑住 ${s.toFixed(1)} 秒，达到目标。`,
  attemptLost: (why, s) => `这次尝试：${why ?? '时间到'}。最长撑住 ${s.toFixed(1)} 秒。`,
  why: {
    'tipped-over': '翻倒了',
    'left-seat': '离开了座位',
    'body-on-floor': '身体碰到地面',
    'hand-on-chair': '用手撑椅子',
    'foot-hooked-chair': '用脚勾椅子',
    'passed-through': '穿过了实物（作废）',
    'numbers-broke': '模拟出错（作废）',
  },
  practice: (attempts, hours) => `累计尝试 ${whole(attempts)} 次，相当于练了约 ${practiced(hours, '小时', '分钟')}`,
  best: (s) => `历史最好：${s.toFixed(1)} 秒`,
  states: { loading: '加载中', ready: '已暂停', training: '训练中', pausing: '正在暂停', finished: '学会了', busy: '另一个标签页正在训练它', failed: '出错了' },
  pretrained: '预训练',
  replay: '回放',
  slow: '0.5×',
  start: '开始训练',
  resume: '继续训练',
  pause: '暂停',
  newest: '看最新一代',
  viewOne: '单个人偶',
  viewRow: '从前和现在',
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
  partNames: { alive: '还在坚持', lift: '椅子翘起', balance: '平衡', feetOff: '双脚离地', jerk: '动作抖动', effort: '费力' },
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
    es: { name: '留下好的', short: 'ES', full: '进化策略', sentence: '64 个略有不同的分身各试一次，下一个大脑向较好的一半靠拢。', differs: '和 1 号房不同，它会在原有的基础上改进。和 3 到 5 号房不同，它只看最后总分，从不问是哪个动作得的分。' },
    grpo: { name: '和别人比', short: 'GRPO', full: '组内相对策略优化', sentence: '从同一个起点试 8 次，以后多做较好那几次里的动作。', differs: '和 4 号房是双胞胎：试法一样，步子一样小，只有打分的人不同。这里整次一起算：只要这次不如别的几次，连开头完美的三秒也算差。' },
    ppo: { name: '有教练', short: 'PPO', full: '近端策略优化', sentence: '每轮练完，教练逐个动作点评：这一下让情况变好还是变坏？', differs: '和 3 号房是双胞胎：试法一样，步子一样小，只有打分的人不同。这里逐个动作算：哪怕整次很糟，开头完美的三秒也能受表扬。' },
    sac: { name: '记笔记', short: 'SAC', full: '柔性演员-评论家', sentence: '把每一刻都记下来，反复翻看旧笔记，还有两位教练。尝试不同做法有额外加分。', differs: '和 4 号房一样有教练。但 3 号和 4 号房学完一轮就忘掉，这间会把同一次摔倒翻出来看几十遍。' },
  },
  milestone: (m) => {
    const at = `第 ${m.generation} 代：`;
    if (m.kind === 'held') return `${at}第一次翘着撑过 ${m.seconds} 秒`;
    if (m.kind === 'passed') return `${at}${m.of} 次里成功了 ${m.passed} 次`;
    return `${at}${m.of} 个没见过的开局里成功 ${m.passed} 次。${m.learned ? '第 1 关学会了。' : '还不够，需要 80 次。'}`;
  },
  noMilestone: '还没有翘着撑满过 1 秒。',
  stuck: (n) => `已经 ${n} 代没有进步了。`,
  curve: {
    first: '第 0 代',
    tip: (g, passed, of, median) => `第 ${g} 代：${of} 次成功 ${passed} 次，中位数 ${median.toFixed(1)} 秒`,
    exam: (passed, of) => `考试：${of} 个新开局成功 ${passed} 次`,
    label: (trained, passed, of) => `${trained} 代的完成度曲线。最近一次测试：${of} 次成功 ${passed} 次。`,
  },
  safety: '模拟演示，请勿模仿。',
};

function practiced(hours: number, h: string, m: string): string {
  const minutes = Math.round(hours * 60);
  return hours < 1 ? `${minutes} ${minutes === 1 ? m.replace(/s$/, '') : m}` : `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} ${h}`;
}
