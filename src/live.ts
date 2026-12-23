// Live view of training that is running on this computer.
// Numbers come from the trainer's own log. The figure is the newest tested brain, simulated here and now.
import type { AttemptResult } from './sim/chairAttempt.ts';
import { LEVELS } from './sim/judge.ts';
import { Figure } from './stage/figure.ts';
import { SimpleStage } from './stage/simpleStage.ts';
import { worldHash } from './train/config.ts';
import type { ExportedCheckpoint, ExportedRun, LiveAi, LiveStatus } from './train/exported.ts';
import { STRATEGIES, STRATEGY_IDS, type StrategyId } from './train/strategies.ts';
import { Curve } from './ui/curve.ts';
import { WHY } from './ui/words.ts';
import type { FromReplay, ToReplay } from './workers/replay.worker.ts';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const stage = new SimpleStage(186);
const worker = new Worker(new URL('./workers/replay.worker.ts', import.meta.url), { type: 'module' });
const curve = new Curve(el('curve'), (g) => {
  following = false;
  wanted = g;
  void requestAttempt();
});
const pick = el<HTMLSelectElement>('run');

let figure: Figure | null = null;
let runs: LiveAi[] = [];
let secondsSinceUpdate = 0;
let chosenRun = new URLSearchParams(location.search).get('ai') ?? 'steady-s1';
let following = true;
let wanted: number | null = null;
let seed = 0;
let showing: { run: string; checkpoint: ExportedCheckpoint; result: AttemptResult; since: number } | null = null;
let pending: { run: string; checkpoint: ExportedCheckpoint } | null = null;

const isTraining = (r: LiveAi): boolean => !r.finished && secondsSinceUpdate < 90;
const currentRun = (): LiveAi | undefined => runs.find((r) => r.name === chosenRun);
const roomName = (r: LiveAi): string => `Room ${STRATEGY_IDS.indexOf(r.strategy as StrategyId) + 1}, ${STRATEGIES[r.strategy as StrategyId].name}`;
const runLabel = (r: LiveAi): string =>
  `${roomName(r)}, AI ${r.number}${r.learnedAt !== null ? ' (learned it)' : r.finished ? ' (not learned)' : ''}`;

async function poll(): Promise<void> {
  try {
    const r = await fetch('/live-data/status');
    if (!r.ok) throw new Error(String(r.status));
    ({ ais: runs, secondsSinceUpdate } = (await r.json()) as LiveStatus);
    drawNumbers();
    if (!showing && !pending) void requestAttempt();
  } catch {
    el('state').textContent = 'No connection to the trainer';
  }
  setTimeout(poll, 1500);
}

/** Fetch a brain and have it simulated from a start it has not been shown in before. */
async function requestAttempt(): Promise<void> {
  const run = currentRun();
  const newest = run?.tests.at(-1)?.generation;
  if (!run || newest === undefined) return;
  const generation = following || wanted === null ? newest : wanted;
  try {
    const r = await fetch(`/live-data/brain/${run.name}/${generation}`);
    if (!r.ok) throw new Error(`generation ${generation} is not available`);
    const { config, checkpoint } = (await r.json()) as { config: ExportedRun['config']; checkpoint: ExportedCheckpoint };
    if (config.world !== worldHash()) throw new Error('this run used different physics or rules');
    pending = { run: run.name, checkpoint };
    worker.postMessage({ type: 'show', config, checkpoint, seed: ++seed } satisfies ToReplay);
  } catch (e) {
    pending = null;
    el('detail').textContent = String(e);
  }
}

worker.onerror = (e) => (el('generation').textContent = `Could not start: ${e.message}`);
worker.onmessage = (e: MessageEvent<FromReplay>) => {
  const m = e.data;
  if (m.type === 'ready') {
    figure = new Figure(m.info);
    stage.scene.add(figure.root);
  } else if (m.type === 'attempt' && pending && m.generation === pending.checkpoint.generation) {
    showing = { ...pending, result: m.result, since: performance.now() };
    pending = null;
    drawNumbers();
  } else if (m.type === 'error') el('detail').textContent = m.message;
};

/** One plain sentence about the latest real event in this run. */
function milestone(r: LiveAi): string {
  let text = '';
  let bestPassed = 0;
  let bestSeconds = 0;
  let lastProgress = 0;
  for (const t of r.tests) {
    const mark = [10, 3, 1].find((s) => t.best >= s && bestSeconds < s);
    const count = [20, 16, 10, 1].find((n) => t.passed >= n && bestPassed < n);
    if (count) text = `Generation ${t.generation}: succeeded in ${t.passed} of ${t.of} tests`;
    else if (mark) text = `Generation ${t.generation}: first time holding the chair tipped for ${mark} second${mark > 1 ? 's' : ''}`;
    if (t.passed > bestPassed || t.best > bestSeconds) lastProgress = t.generation;
    bestPassed = Math.max(bestPassed, t.passed);
    bestSeconds = Math.max(bestSeconds, t.best);
  }
  const exam = r.exams.at(-1);
  if (exam) return `Generation ${exam.generation}: ${exam.passed} of ${exam.of} on starts it had never seen. ${exam.passed >= 80 ? 'It has learned level 1.' : 'Not enough yet: it needs 80.'}`;
  const stuck = (r.tests.at(-1)?.generation ?? 0) - lastProgress;
  if (stuck >= 50) return `No progress for ${stuck} generations.`;
  return text || 'It has not managed to hold the chair tipped yet.';
}

function drawNumbers(): void {
  const run = currentRun();
  if (!run) {
    el('generation').textContent = 'Waiting for training to start';
    return;
  }
  const live = isTraining(run);
  el('state').textContent = live ? 'Training live' : run.finished ? 'Training finished' : 'Training stopped';
  el('progress').textContent = `Trained to generation ${run.generation}. ${run.attempts.toLocaleString('en')} attempts, about ${run.simHours.toFixed(1)} hours of practice.`;
  document.body.dataset['trainedTo'] = String(run.generation);
  if (pick.options.length !== runs.length) pick.replaceChildren(...runs.map((r) => new Option(runLabel(r), r.name)));
  else runs.forEach((r, i) => ((pick.options[i] as HTMLOptionElement).text = runLabel(r)));
  pick.value = chosenRun;
  el('room').textContent = `${roomName(run)}, AI ${run.number}: ${STRATEGIES[run.strategy as StrategyId].sentence}`;
  el('milestone').textContent = milestone(run);
  const mine = showing?.run === run.name ? showing : null;
  curve.update({ tests: run.tests, exams: run.exams, trainedTo: run.generation, showing: mine?.checkpoint.generation ?? null });
  if (!mine) return;
  // The two big numbers always belong to the brain on screen, never to the trainer.
  const c = mine.checkpoint;
  el('generation').textContent = `Generation ${c.generation}`;
  el('rate').textContent = `Success ${Math.round((100 * c.passed) / c.of)}%`;
  const newest = run.tests.at(-1)?.generation;
  el('detail').textContent =
    `Median hold ${c.median.toFixed(1)} s, goal 10 s at ${LEVELS[1].minTiltDeg}° or more. ` + (c.generation === newest ? 'This is the newest tested brain.' : `Replay. The newest tested brain is generation ${newest}.`);
  document.body.dataset['generation'] = String(c.generation);
}

pick.onchange = () => {
  chosenRun = pick.value;
  following = true;
  drawNumbers();
  void requestAttempt();
};
el('follow').onclick = () => {
  following = true;
  void requestAttempt();
};

let last = 0;
function draw(now: number): void {
  requestAnimationFrame(draw);
  if (now - last < 31) return; // 30 pictures a second, to leave the processor to the training
  last = now;
  if (figure && showing) {
    const { result, since } = showing;
    const t = (now - since) / 1000;
    const f = Math.max(0, Math.min(result.frames.length - 1, t * 30));
    const i = Math.floor(f);
    const a = result.frames[i] as Float32Array;
    figure.pose(a, result.frames[i + 1] ?? a, f - i);
    const over = t >= result.duration;
    el('now').textContent = !over
      ? `This attempt: ${Math.max(0, t).toFixed(1)} s`
      : result.success
        ? `This attempt: held for ${result.seconds.toFixed(1)} s. Goal reached.`
        : `This attempt: ${result.failed ? WHY[result.failed] : 'time is up'}. Longest hold ${result.seconds.toFixed(1)} s.`;
    if (t > result.duration + 1.5 && !pending) void requestAttempt();
  }
  stage.render();
}
requestAnimationFrame(draw);
void poll();
