// Temporary page for phase 1: shows any tested generation, simulated again right now.
import type { AttemptResult } from './sim/chairAttempt.ts';
import { worldHash } from './train/config.ts';
import { Figure } from './stage/figure.ts';
import { SimpleStage } from './stage/simpleStage.ts';
import type { ExportedCheckpoint, ExportedRun } from './train/exported.ts';
import type { FromReplay, ToReplay } from './workers/replay.worker.ts';

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const RUNS = ['level1-s1', 'level1-s2', 'level1-s3'];
const WHY: Record<string, string> = {
  'tipped-over': 'tipped over',
  'left-seat': 'came off the seat',
  'body-on-floor': 'touched the floor with more than the feet',
  'hand-on-chair': 'held on to the chair',
  'foot-hooked-chair': 'hooked a foot around the chair',
  'passed-through': 'pushed through a solid object, does not count',
  'numbers-broke': 'simulation error, does not count',
};

const stage = new SimpleStage();
const worker = new Worker(new URL('./workers/replay.worker.ts', import.meta.url), { type: 'module' });
let figure: Figure | null = null;
let run: ExportedRun | null = null;
let showing: { checkpoint: ExportedCheckpoint; result: AttemptResult; since: number; waiting: boolean } | null = null;
let displaySeed = 1;

const slider = el<HTMLInputElement>('time');
const selected = (): ExportedCheckpoint | undefined => run?.checkpoints[Number(slider.value)];

function ask(type: ToReplay['type']): void {
  const checkpoint = selected();
  if (run && checkpoint) worker.postMessage({ type, config: run.config, checkpoint, seed: displaySeed } satisfies ToReplay);
}

worker.onerror = (e) => fail(e.message || 'the physics engine did not start');
worker.onmessage = (e: MessageEvent<FromReplay>) => {
  const m = e.data;
  if (m.type === 'error') fail(m.message);
  else if (m.type === 'ready') {
    figure = new Figure(m.info);
    stage.scene.add(figure.root);
  } else if (m.type === 'attempt') {
    const checkpoint = run?.checkpoints.find((c) => c.generation === m.generation);
    if (!checkpoint || checkpoint !== selected()) return; // the slider has moved on
    // Every number on screen is set here, from the checkpoint whose brain is being shown.
    showing = { checkpoint, result: m.result, since: performance.now(), waiting: false };
    el('generation').textContent = `Generation ${checkpoint.generation}`;
    el('rate').textContent = `Success ${Math.round((100 * checkpoint.passed) / checkpoint.of)}%`;
    el('detail').textContent =
      `${checkpoint.passed} of ${checkpoint.of} tests. Median ${checkpoint.median.toFixed(1)} s, goal 10 s. ` +
      `${checkpoint.attempts.toLocaleString('en')} practice attempts, about ${checkpoint.simHours.toFixed(1)} hours of practice.`;
    document.body.dataset['generation'] = String(checkpoint.generation);
  } else {
    const c = run?.checkpoints.find((x) => x.generation === m.generation);
    const same = c?.seconds ? JSON.stringify(c.seconds) === JSON.stringify(m.seconds) : null;
    el('check').textContent =
      `Generation ${m.generation} again: ${m.passed}/20. ` +
      (same === null ? 'No stored attempts to compare with.' : same ? 'All 20 results match the training record exactly.' : 'Results DIFFER from the training record.');
    document.body.dataset['check'] = String(same);
  }
};
function fail(message: string): void {
  el('generation').textContent = 'Could not start';
  el('detail').textContent = message;
}

async function load(name: string): Promise<void> {
  const r = await fetch(`./runs/${name}.json`);
  if (!r.ok) throw new Error(`no training run called ${name}`);
  run = (await r.json()) as ExportedRun;
  if (run.config.world !== worldHash()) throw new Error('This brain was trained with different physics or rules.');
  slider.max = String(run.checkpoints.length - 1);
  slider.value = slider.max;
  el('tag').textContent = 'Pre-trained · replay of a stored brain';
  el('check').textContent = '';
  ask('show');
}

const pick = el<HTMLSelectElement>('run');
for (const name of RUNS) pick.append(new Option(`Training run ${name.slice(-1)}`, name));
pick.onchange = () => void load(pick.value).catch((e: unknown) => fail(String(e)));
slider.oninput = () => ask('show');
el('again').onclick = () => {
  displaySeed++;
  ask('show');
};
el('retest').onclick = () => {
  el('check').textContent = 'Testing…';
  ask('retest');
};
const asked = new URLSearchParams(location.search).get('run');
if (asked) pick.value = asked;
void load(asked ?? (RUNS[0] as string)).catch((e: unknown) => fail(String(e)));

function draw(now: number): void {
  requestAnimationFrame(draw);
  if (figure && showing) {
    const { result, since } = showing;
    const t = (now - since) / 1000;
    const f = Math.min(result.frames.length - 1, t * 30);
    const i = Math.floor(f);
    const a = result.frames[i] as Float32Array;
    figure.pose(a, result.frames[i + 1] ?? a, f - i);
    const over = t >= result.duration;
    el('now').textContent = !over
      ? `This attempt: ${t.toFixed(1)} s`
      : result.success
        ? `This attempt: held for ${result.seconds.toFixed(1)} s. Goal reached.`
        : `This attempt: ${result.failed ? WHY[result.failed] : 'time is up'}. Longest hold ${result.seconds.toFixed(1)} s.`;
    document.body.dataset['t'] = t.toFixed(2);
    if (t > result.duration + 2 && !showing.waiting) {
      // Never loop the same attempt: a new start every time.
      showing.waiting = true; // the last pose stays until the next attempt arrives
      displaySeed++;
      ask('show');
    }
  }
  stage.render();
}
requestAnimationFrame(draw);
