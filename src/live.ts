// Live view of training that is running on this computer.
// Numbers come from the trainer's own log. The figure is the newest tested brain, simulated here and now.
import { LEVELS } from './sim/judge.ts';
import { MainStage } from './stage/mainStage.ts';
import type { ExportedCheckpoint, ExportedRun, LiveAi, LiveStatus } from './train/exported.ts';
import { milestones, stuckFor } from './train/history.ts';
import { worldHash } from './train/config.ts';
import { ALGORITHM_IDS } from './train/algorithms/index.ts';
import { Curve } from './ui/curve.ts';
import { type Brain, Player } from './ui/player.ts';
import { EN } from './ui/words.ts';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const player = new Player(new MainStage(186), chooseBrain);
player.onShow = () => drawNumbers();
player.onError = (message) => (el('detail').textContent = message);
const curve = new Curve(el('curve'), (g) => {
  wanted = g;
  void player.next();
});
const pick = el<HTMLSelectElement>('run');

let runs: LiveAi[] = [];
let secondsSinceUpdate = 0;
let chosenRun = new URLSearchParams(location.search).get('ai') ?? 'ppo-s1';
let wanted: number | null = null; // null follows the newest test

const isTraining = (r: LiveAi): boolean => !r.finished && secondsSinceUpdate < 90;
const currentRun = (): LiveAi | undefined => runs.find((r) => r.name === chosenRun);
const roomName = (r: LiveAi): string => `Room ${ALGORITHM_IDS.indexOf(r.strategy) + 1}, ${EN.ways[r.strategy].name} (${EN.ways[r.strategy].short})`;
const runLabel = (r: LiveAi): string =>
  `${roomName(r)}, AI ${r.number}${r.learnedAt !== null ? ' (learned it)' : r.finished ? ' (not learned)' : ''}`;

async function poll(): Promise<void> {
  try {
    const r = await fetch('/live-data/status');
    if (!r.ok) throw new Error(String(r.status));
    ({ ais: runs, secondsSinceUpdate } = (await r.json()) as LiveStatus);
    drawNumbers();
    if (!player.showing && !player.waiting) void player.next();
  } catch {
    el('state').textContent = 'No connection to the trainer';
  }
  setTimeout(poll, 1500);
}

async function chooseBrain(): Promise<Brain[] | null> {
  const run = currentRun();
  const generation = wanted ?? run?.tests.at(-1)?.generation;
  if (!run || generation === undefined) return null;
  const r = await fetch(`/live-data/brain/${run.name}/${generation}`);
  if (!r.ok) throw new Error(`generation ${generation} is not available`);
  const { config, checkpoint } = (await r.json()) as { config: ExportedRun['config']; checkpoint: ExportedCheckpoint };
  if (config.world !== worldHash(config.level)) throw new Error('this run used different physics or rules');
  return [{ run: run.name, config, checkpoint }];
}

/** One plain sentence about the latest real event in this run. */
function milestone(r: LiveAi): string {
  const m = milestones(r).at(-1);
  const stuck = stuckFor(r);
  return `${stuck >= 50 && r.learnedAt === null ? `${EN.stuck(stuck)} ` : ''}${m ? EN.milestone(m, 1) : EN.noMilestone}`;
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
  el('room').textContent = `${roomName(run)}, AI ${run.number}: ${EN.ways[run.strategy].sentence} ${EN.ways[run.strategy].differs}`;
  el('milestone').textContent = milestone(run);
  const mine = player.showing?.run === run.name ? player.showing : null;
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
  wanted = null;
  drawNumbers();
  void player.next();
};
el('follow').onclick = () => {
  wanted = null;
  void player.next();
};

let last = 0;
function draw(now: number): void {
  requestAnimationFrame(draw);
  if (now - last < 31) return; // 30 pictures a second, to leave the processor to the training
  last = now;
  player.draw(now);
  el('now').textContent = player.sentence(EN);
}
requestAnimationFrame(draw);
void poll();
