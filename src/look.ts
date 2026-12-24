// Only for work on the pictures, not part of the website:
//   look.html?from=2,-3,1&at=0,0,0.8&ai=sac-s101&frame=40
//   look.html?event=duel&base=/runs/try&ai=start   (files of one's own instead of the trainer, without `from`: the camera of the website)
import type { EventId } from './sim/events.ts';
import type { ModelInfo } from './sim/modelInfo.ts';
import { Figure } from './stage/figure.ts';
import { MainStage } from './stage/mainStage.ts';
import { type RecordedView, decodeFloats } from './train/exported.ts';

const ask = new URLSearchParams(location.search);
const three = (key: string): [number, number, number] | null => (ask.get(key)?.split(',').map(Number) as [number, number, number] | undefined) ?? null;
const json = async <T>(path: string): Promise<T> => (await (await fetch(ask.has('base') ? `${ask.get('base')}/${path}.json` : `/live-data/${path}`)).json()) as T;

const clock = (what: string): void => console.log(`${(performance.now() / 1000).toFixed(1)} s  ${what}`);
clock('start');
const event = (ask.get('event') ?? 'chair') as EventId;
const stage = new MainStage(0);
stage.event = event;
clock('gym ready');
const info = await json<ModelInfo>('model');
const view = await json<RecordedView>(`view/${ask.get('ai') ?? 'es-s101'}`);
const frames = decodeFloats(view.attempts[Number(ask.get('attempt') ?? 0)]!.frames);
const i = Math.min(Number(ask.get('frame') ?? 0), frames.length / info.nq - 1);
const figure = new Figure(event, info, await stage.bones);
figure.number = ask.get('number') ?? String(view.generation);
if (event === 'toss') figure.jobs = ['BASE', 'BASE', 'BACK'];
const pose = frames.subarray(i * info.nq, (i + 1) * info.nq);
figure.pose(pose, pose, 0);
stage.scene.add(figure.root);
clock('figure ready');
if (event === 'duel') for (let k = 0; k < 40; k++) stage.watch(figure.places, 1);
const from = three('from');
if (from) stage.look(from, three('at') ?? [0.1, 0, 0.8]);
type Point = [number, number, number];
Object.assign(window, { look: (a: Point, b: Point) => (stage.look(a, b), stage.render()) });
if (ask.has('still')) (stage.render(), clock('first picture'));
else {
  const t0 = performance.now();
  let n = 0;
  const draw = (): void => {
    stage.render();
    n++;
    document.body.dataset['frames'] = String(n);
    if (n === 60) console.log(`${(60000 / (performance.now() - t0)).toFixed(0)} pictures per second`);
    requestAnimationFrame(draw);
  };
  draw();
}
