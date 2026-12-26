// Live view of training that is running on this computer.
// Numbers come from the trainer's own log. The figure is the newest tested brain, simulated here and now.
import { EVENT_IDS, type EventId, unitOf } from './sim/events.ts';
import { MainStage } from './stage/mainStage.ts';
import type { ExportedCheckpoint, ExportedRun, LiveAi, LiveStatus } from './train/exported.ts';
import { milestones, stuckFor } from './train/history.ts';
import { worldHash } from './train/config.ts';
import { Curve } from './ui/curve.ts';
import { type Brain, Player } from './ui/player.ts';
import { EN } from './ui/words.ts';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const asked = new URLSearchParams(location.search).get('event') as EventId;
const event: EventId = EVENT_IDS.includes(asked) ? asked : 'chair';
const from = `/live-data/${event}`;
const player = new Player(new MainStage(186), chooseBrain);
player.open(event);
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

// An AI that goes up a level practises on under a new name (ppo-s1, then ppo-s1-level2). It is still the same AI, so the page stays with it.
const person = (name: string): string => name.replace(/-level\d$/, '');
const currentRun = (): LiveAi | undefined => runs.find((r) => person(r.name) === person(chosenRun));
const roomName = (r: LiveAi): string => `${EN.ways[r.strategy].name} (${EN.ways[r.strategy].short})`;
const runLabel = (r: LiveAi): string =>
  `${roomName(r)}, AI ${r.number}${r.learnedAt !== null ? ' (learned it)' : r.finished ? ' (not learned)' : ''}`;

async function poll(): Promise<void> {
  try {
    const r = await fetch(`${from}/status`);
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
  const r = await fetch(`${from}/brain/${run.name}/${generation}`);
  if (!r.ok) throw new Error(`generation ${generation} is not available`);
  const { config, checkpoint } = (await r.json()) as { config: ExportedRun['config']; checkpoint: ExportedCheckpoint };
  if (config.world !== worldHash(config.event, config.level)) throw new Error('this run used different physics or rules');
  return [{ run: run.name, config, checkpoint }];
}

/** One plain sentence about the latest real event in this run. */
function milestone(r: LiveAi): string {
  const m = milestones(r).at(-1);
  const stuck = stuckFor(r);
  return `${stuck >= 50 && r.learnedAt === null ? `${EN.stuck(stuck)} ` : ''}${m ? EN.milestone(m, EN.events[event], r.climb?.level ?? 1) : EN.events[event].notYet}`;
}

function drawNumbers(): void {
  const run = currentRun();
  if (!run) {
    el('generation').textContent = 'Waiting for training to start';
    return;
  }
  // GitHub's computers send their news every few minutes.
  const [w, ago] = [EN.rooms, secondsSinceUpdate];
  el('state').textContent = run.finished ? w.finished : ago < 90 ? w.live : (ago < 900 ? w.asOf : w.silent)(Math.round(ago / 60));
  el('progress').textContent = `Trained to generation ${run.generation}. ${run.attempts.toLocaleString('en')} attempts, about ${run.simHours.toFixed(1)} hours of practice.`;
  document.body.dataset['trainedTo'] = String(run.generation);
  if (chosenRun !== run.name) {
    chosenRun = run.name;
    wanted = null; // a brain picked on the curve belongs to the level it was tested at
  }
  if (pick.options.length !== runs.length) pick.replaceChildren(...runs.map(() => new Option()));
  runs.forEach((r, i) => Object.assign(pick.options[i]!, { text: runLabel(r), value: r.name }));
  pick.value = run.name;
  el('room').textContent = `${roomName(run)}, AI ${run.number}: ${EN.ways[run.strategy].sentence} ${EN.ways[run.strategy].differs}`;
  el('milestone').textContent = milestone(run);
  const mine = player.showing?.run === run.name ? player.showing : null;
  curve.amount = (n) => EN.amount(n, unitOf(event, run.climb?.level ?? 1));
  curve.update({ tests: run.tests, exams: run.exams, trainedTo: run.generation, showing: mine?.checkpoint.generation ?? null });
  if (!mine) return;
  // The two big numbers always belong to the brain on screen, never to the trainer.
  const c = mine.checkpoint;
  el('generation').textContent = `Generation ${c.generation}`;
  el('rate').textContent = `Success ${Math.round((100 * c.passed) / c.of)}%`;
  const newest = run.tests.at(-1)?.generation;
  el('detail').textContent =
    `${EN.events[event].result(c.median, EN.events[event].levels[mine.config.level]!.goal, mine.config.level)}. ` + (c.generation === newest ? 'This is the newest tested brain.' : `Replay. The newest tested brain is generation ${newest}.`);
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
