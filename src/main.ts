// The main page: watch an AI learn, in this browser or in a run trained before.
import { EVENT_IDS, type EventId, unitOf } from './sim/events.ts';
import { type LevelId, levelAt } from './sim/judge.ts';
import { MainStage } from './stage/mainStage.ts';
import type { ExportedCheckpoint, ExportedRunInfo } from './train/exported.ts';
import { hasClass } from './train/classroom.ts';
import { milestones, stuckFor } from './train/history.ts';
import { BrowserSource, RecordedSource, type Source } from './train/source.ts';
import { ALGORITHM_IDS, type AlgorithmId } from './train/algorithms/index.ts';
import { AdvancedPanel, type Settings } from './ui/advanced.ts';
import { Curve } from './ui/curve.ts';
import { type Brain, Player } from './ui/player.ts';
import { EN, type EventWords, ZH, type Words } from './ui/words.ts';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const goButton = el<HTMLButtonElement>('go');
const eventPick = el<HTMLSelectElement>('event-pick');
const sourcePick = el<HTMLSelectElement>('source');
const strategyPick = el<HTMLSelectElement>('strategy');
const levelPick = el<HTMLSelectElement>('level');

// One generation is split into 16 jobs, so more threads than that would have nothing to do.
const MOST_WORKERS = Math.min(16, Math.max(2, navigator.hardwareConcurrency || 2));

interface Choice extends Settings {
  event: EventId;
  kind: Source['kind'];
  strategy: AlgorithmId;
  seed: number;
  /** Only pre-trained AIs went beyond level 1. */
  level: LevelId;
  lang: 'en' | 'zh';
}
/** What this visitor chose last time. The training itself is kept in src/train/store.ts. */
const memory = {
  read(): Partial<Choice> {
    try {
      return JSON.parse(localStorage.getItem('choice') ?? '{}') as Partial<Choice>;
    } catch {
      return {};
    }
  },
  write(c: Choice): void {
    try {
      localStorage.setItem('choice', JSON.stringify(c));
    } catch {
      /* the page works without it */
    }
  },
  /** Was training going on in this tab? Then a refresh carries on by itself. */
  get training(): boolean {
    try {
      return sessionStorage.getItem('training') === '1';
    } catch {
      return false;
    }
  },
  set training(on: boolean) {
    try {
      sessionStorage.setItem('training', on ? '1' : '0');
    } catch {
      /* the page works without it */
    }
  },
};

const choice: Choice = { event: 'chair', kind: 'browser', strategy: 'ppo', seed: 1, level: 1, lang: 'en', workers: Math.max(2, MOST_WORKERS - 2), savePower: false, slow: false, ...memory.read() };
choice.workers = Math.min(MOST_WORKERS, choice.workers);
let words: Words = choice.lang === 'zh' ? ZH : EN;
let recorded: ExportedRunInfo[] = [];
let source: Source | null = null;
let opening = 0;
let problem = '';
/** Generation the visitor picked, or null to follow the newest test. */
let picked: number | null = null;
/** One figure from close by, the same AI at up to five stages of its training, or 36 practice tries at once. */
type View = 'one' | 'row' | 'class';
let view: View = 'one';

const stage = new MainStage(() => document.querySelector('footer')?.offsetHeight ?? 0);
const curve = new Curve(el('curve'), (g) => pick(g));
const panel = new AdvancedPanel(el('panel'));
const player = new Player(stage, chooseBrain);
player.onShow = () => {
  problem = ''; // whatever went wrong before, somebody is on screen now
  writeFloor();
  update();
};
player.onReady = update;
player.onError = (message) => {
  problem = message;
  update();
};

const wayName = (id: AlgorithmId): string => `${words.ways[id].name} (${words.ways[id].short})`;
const eventWords = (): EventWords => words.events[choice.event];
/** A result with its unit: seconds held, or steps or metres. */
const amount = (n: number): string => words.amount(n, unitOf(choice.event, source?.config.level ?? 1));
const runName = (s: Source): string => `${s.kind}-${s.config.event}-${s.config.strategy}-${s.config.runSeed}-${s.config.level}`;
const newest = (): number | undefined => source?.history.tests.at(-1)?.generation;
/** The tests whose brains can be watched. The curve shows all of them. */
const watchable = (s: Source): Source['history']['tests'] => s.history.tests.filter((t) => s.brains?.has(t.generation) ?? true);
const threads = (): number => (choice.savePower ? Math.max(1, Math.floor(choice.workers / 2)) : choice.workers);

/** Generation 0, three in between, and the one that is chosen: evenly spread over the tests so far. */
function stages(tests: readonly { generation: number }[], last: number): number[] {
  const upTo = tests.map((t) => t.generation).filter((g) => g <= last);
  const count = innerWidth > innerHeight ? 5 : 3;
  const spread = Array.from({ length: count }, (_, i) => upTo[Math.round((i * (upTo.length - 1)) / (count - 1))]);
  return [...new Set(spread.filter((g) => g !== undefined))];
}
async function chooseBrain(): Promise<Brain[] | null> {
  const from = source;
  const generation = picked ?? newest();
  if (!from || generation === undefined) return null;
  const list = await Promise.all((view === 'row' ? stages(watchable(from), generation) : [generation]).map((g) => from.checkpoint(g)));
  if (from !== source || list.some((c) => !c)) return null;
  return list.map((c) => ({ run: runName(from), config: from.config, checkpoint: c as ExportedCheckpoint }));
}

const ofEvent = (): ExportedRunInfo[] => recorded.filter((r) => r.event === choice.event);

function pick(generation: number | null): void {
  picked = generation === newest() ? null : generation;
  const wanted = picked ?? newest();
  if (player.showing?.checkpoint.generation !== wanted) void player.next();
  update();
}

async function openSource(change: Partial<Choice> = {}, carryOn = false): Promise<void> {
  const mine = ++opening;
  Object.assign(choice, change);
  source?.close();
  source = null;
  picked = null;
  problem = '';
  player.open(choice.event);
  // Not every event has been trained before.
  if (choice.kind === 'recorded' && !ofEvent().length) choice.kind = 'browser';
  buildControls();
  update();
  try {
    let next: Source;
    if (choice.kind === 'recorded') {
      // As close to the wish as possible: the same way of practising first, then the level, then the same AI.
      const fit = (r: ExportedRunInfo): number => (r.strategy === choice.strategy ? 4 : 0) + (r.level === choice.level ? 2 : 0) + (r.seed === choice.seed ? 1 : 0);
      const run = ofEvent().reduce<ExportedRunInfo | undefined>((a, b) => (!a || fit(b) > fit(a) ? b : a), undefined);
      if (!run) throw new Error('No pre-trained runs were published with this page.');
      Object.assign(choice, { strategy: run.strategy, seed: run.seed, level: run.level });
      next = await RecordedSource.load(run.name);
    } else next = new BrowserSource(choice.event, choice.strategy, choice.seed);
    if (mine !== opening) return next.close();
    source = next;
  } catch (e) {
    if (mine === opening) problem = String(e);
    return update();
  }
  memory.write(choice);
  let started = !carryOn;
  source.onChange = () => {
    if (!started && source?.state === 'ready') {
      started = true;
      source.start(threads());
    }
    if (source?.history.tests.length === 0) player.clear(); // nothing trained yet, or everything deleted
    else if (!player.showing && !player.waiting) void player.next();
    update();
  };
  if (source.history.tests.length > 0) void player.next();
  buildControls();
  update();
}

const training = (): boolean => source?.state === 'training';
function toggle(): void {
  if (!source || source.kind !== 'browser') return;
  if (training()) {
    source.pause();
    memory.training = false;
    // Everything on screen comes to rest: no late jump to a newer brain after pausing.
    if (picked === null && player.showing?.checkpoint.generation !== newest()) void player.next();
  } else {
    source.start(threads());
    memory.training = true;
  }
}

function buildControls(): void {
  document.documentElement.lang = words.code;
  document.title = words.title;
  const level = source?.config.level ?? 1;
  curve.words = words.curve;
  curve.amount = amount;
  el('event').textContent = `${words.title} · ${words.atLevel(eventWords().name, level)}`;
  el('safety').textContent = words.safety;
  player.jobs = words.tossJobs;
  el('advanced').textContent = words.advanced;
  el('language').textContent = words.other;
  el('rooms-link').textContent = words.rooms.title;
  el('newest').textContent = words.newest;
  el('view-one').textContent = words.viewOne;
  el('view-row').textContent = words.viewRow;
  el('view-class').textContent = words.viewClass;
  writeFloor();
  eventPick.replaceChildren(...EVENT_IDS.map((e) => new Option(words.events[e].name, e)));
  eventPick.value = choice.event;
  eventPick.title = words.eventPick;
  const before = ofEvent();
  sourcePick.replaceChildren(new Option(words.here, 'browser'), ...(before.length ? [new Option(words.recorded, 'recorded')] : []));
  sourcePick.value = choice.kind;
  sourcePick.hidden = before.length === 0;
  const offered = choice.kind === 'recorded' ? ALGORITHM_IDS.filter((s) => before.some((r) => r.strategy === s)) : ALGORITHM_IDS;
  strategyPick.replaceChildren(...offered.map((s) => new Option(wayName(s), s)));
  strategyPick.value = choice.strategy;
  const levels = [...new Set(before.filter((r) => r.strategy === choice.strategy).map((r) => r.level))].sort();
  levelPick.replaceChildren(...levels.map((l) => new Option(levelAt(eventWords().levels, l).name, String(l))));
  levelPick.value = String(level);
  levelPick.hidden = choice.kind !== 'recorded' || levels.length < 2;
  strategyPick.title = `${words.ways[choice.strategy].sentence} ${words.ways[choice.strategy].differs}`;
  panel.build(words, choice, choice.seed, MOST_WORKERS, choice.kind === 'browser', {
    change(s) {
      Object.assign(choice, s);
      memory.write(choice);
      player.speed = choice.slow ? 0.5 : 1;
      if (training()) source?.start(threads()); // the new number of threads counts from the next generation
      update();
    },
    openSeed: (seed) => void openSource({ seed }),
    async retest() {
      if (!player.showing) return '';
      const r = await player.retest(player.showing);
      return words.retested(r.generation, r.passed, r.same);
    },
    exportRun: (kind) => void exportRun(kind),
    restart() {
      picked = null;
      memory.training = false;
      source?.restart();
    },
  });
}

/** In the row, the floor says which stage of the training everybody comes from. */
function writeFloor(): void {
  const row = player.lineup.length > 1 && player.lineup.length <= 5 ? player.lineup : [];
  stage.write(row.map(({ checkpoint: c }) => [words.generation(c.generation), words.success(percent(c))]));
}
function setView(to: View): void {
  view = to;
  player.wholeClass = to === 'class';
  if (newest() !== undefined) void player.next();
  update();
}

/** What the 36 tries of a class have in common depends on the way of practising. */
const classKind = { luck: 'luck', es: 'es', grpo: 'groups', ppo: 'groups', td3: 'single', sac: 'single', mbpo: 'single' } as const satisfies Record<AlgorithmId, keyof Words['classHint']>;
const percent = (c: { passed: number; of: number }): number => Math.round((100 * c.passed) / c.of);

/** Writes every number on the page. Nothing here counts or guesses: all of it was reported by the trainer. */
function update(): void {
  const h = source?.history;
  const state = source?.state ?? 'loading';
  const level = source?.config.level ?? 1;
  const mine = source && player.showing?.run === runName(source) ? player.showing : null;
  const last = newest();
  const untouched = source?.kind === 'browser' && state === 'ready' && player.ready && h?.generation === 0 && last === undefined;

  // The big numbers belong to the brain on screen, never to the trainer.
  const c: ExportedCheckpoint | undefined = mine?.checkpoint;
  el('generation').textContent = c ? words.generation(c.generation) : untouched ? words.notStarted : state === 'training' ? words.testingFirst : problem || state === 'busy' || state === 'failed' ? '' : words.loading;
  el('rate').textContent = c ? words.success(percent(c)) : '';
  el('result').textContent = c ? eventWords().result(c.median, levelAt(eventWords().levels, level).goal, level) : '';
  const isReplay = c !== undefined && last !== undefined && c.generation !== last;
  el('where').textContent =
    problem || source?.message || (untouched ? words.startHint : c && h && h.generation !== c.generation ? (source?.kind === 'recorded' ? words.recordedReplay : words.replaying)(h.generation, c.generation) : '');
  el('intro').hidden = !untouched;
  const way = words.ways[choice.strategy];
  el('intro').textContent = `${wayName(choice.strategy)}: ${way.sentence} ${way.differs}`;

  const label = source?.kind === 'recorded' ? words.pretrained : untouched ? words.notStarted : problem && !source ? words.states.failed : state === 'ready' && !player.ready ? words.states.loading : words.states[state];
  el('state').textContent = [label, isReplay ? words.replay : '', choice.slow && c ? words.slow : ''].filter(Boolean).join(' · ');
  el('totals').textContent = h && h.attempts > 0 ? words.practice(h.attempts, h.simHours) : '';
  const best = h?.tests.at(-1)?.best;
  el('best').textContent = best === undefined ? '' : words.best(amount(best));

  const marks = h ? milestones(h) : [];
  const stuck = h ? stuckFor(h) : 0;
  const story = marks.at(-1);
  const tale = story ? words.milestone(story, eventWords(), level) : eventWords().notYet;
  el('milestone').textContent =
    source && !source.permanent ? words.unsaved : last === undefined ? '' : stuck >= 50 && !h?.learnedAt ? `${words.stuck(stuck)} ${tale}` : tale;
  curve.update({ tests: h?.tests ?? [], exams: h?.exams ?? [], trainedTo: h?.generation ?? 0, showing: c?.generation ?? null, marks: marks.map((m) => m.generation), brains: source?.brains ?? null });

  for (const v of ['one', 'row', 'class'] as const) el(`view-${v}`).setAttribute('aria-pressed', String(view === v));
  el('view-class').hidden = !!mine && !hasClass(mine.config, mine.checkpoint);
  const many = player.lineup.length > 1;
  document.body.classList.toggle('row-view', many);
  if (mine && many) el('result').textContent = player.isClass ? [words.classHint[classKind[mine.config.strategy]](player.lineup.length), mine.checkpoint.help ? words.sling(Math.round(100 * mine.checkpoint.help)) : '', mine.checkpoint.easier ? words.easier(Math.round(100 * mine.checkpoint.easier)) : ''].join(' ').trim() : words.rowHint;

  goButton.hidden = source?.kind === 'recorded';
  goButton.textContent = training() ? words.pause : untouched || !source ? words.start : words.resume;
  goButton.disabled = !player.ready || (state !== 'training' && state !== 'ready' && state !== 'failed');
  el('newest').hidden = picked === null;
  if (h) panel.update(words, h);
  Object.assign(document.body.dataset, { state, figure: player.ready, trainedTo: h?.generation ?? '', generation: c?.generation ?? '', attempts: h?.attempts ?? '' });
}

async function exportRun(kind: 'json' | 'csv'): Promise<void> {
  const run = await source?.exportRun();
  if (!run) return;
  const table = ['generation,passed,of,median_seconds,best_seconds,attempts,practice_hours', ...run.checkpoints.map((c) => [c.generation, c.passed, c.of, c.median, c.best, c.attempts, c.simHours].join(','))];
  const text = kind === 'json' ? JSON.stringify(run) : `${table.join('\n')}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: kind === 'json' ? 'application/json' : 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: `ai-sports-day-${run.name}.${kind}` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

goButton.onclick = toggle;
el('newest').onclick = () => pick(null);
for (const v of ['one', 'row', 'class'] as const) el(`view-${v}`).onclick = () => setView(v);
eventPick.onchange = () => void openSource({ event: eventPick.value as EventId });
sourcePick.onchange = () => void openSource({ kind: sourcePick.value as Source['kind'] });
levelPick.onchange = () => void openSource({ level: Number(levelPick.value) as LevelId });
strategyPick.onchange = () => void openSource({ strategy: strategyPick.value as AlgorithmId });
el('language').onclick = () => {
  choice.lang = choice.lang === 'en' ? 'zh' : 'en';
  words = choice.lang === 'zh' ? ZH : EN;
  memory.write(choice);
  buildControls();
  update();
};
el('advanced').onclick = () => {
  const box = el('panel');
  box.hidden = !box.hidden;
  el('advanced').textContent = box.hidden ? words.advanced : words.close;
  el('advanced').setAttribute('aria-expanded', String(!box.hidden));
  stage.sidePanel = box.offsetWidth;
};
document.addEventListener('keydown', (e) => {
  if ((e.target as Element).closest('button, select, input') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') {
    e.preventDefault();
    toggle();
  }
  const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
  const tests = source ? watchable(source) : [];
  const at = tests.findIndex((t) => t.generation === (picked ?? player.showing?.checkpoint.generation));
  const to = tests[at + step];
  if (step && at >= 0 && to) pick(to.generation);
});

function draw(now: number): void {
  requestAnimationFrame(draw);
  player.draw(now);
  const text = player.sentence(words);
  if (el('now').textContent !== text) el('now').textContent = text;
}

player.speed = choice.slow ? 0.5 : 1;
buildControls();
update();
requestAnimationFrame(draw);
recorded = await RecordedSource.list();
// Came here from a room: ?watch=ppo-s3
const wanted = recorded.find((r) => r.name === new URLSearchParams(location.search).get('watch'));
if (wanted) Object.assign(choice, { event: wanted.event, kind: 'recorded', strategy: wanted.strategy, seed: wanted.seed, level: wanted.level });
// First visit: show something that has already learned, if there is any. Its label says pre-trained.
else if (!memory.read().kind && recorded[0]) Object.assign(choice, { event: recorded[0].event, kind: 'recorded', strategy: recorded[0].strategy, seed: recorded[0].seed, level: recorded[0].level });
await openSource({}, choice.kind === 'browser' && memory.training);
