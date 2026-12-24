// Temporary page for phase 0. The real interface replaces it in phases 2 and 3.
import {
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from 'three';
import { simToWorld } from './stage/coords.ts';
import { loadBones } from './stage/bones.ts';
import { Figure } from './stage/figure.ts';
import type { FromWorker, ToWorker } from './workers/phase0.worker.ts';

const facts = new Map<string, string>();
const list = document.querySelector('#facts') as HTMLElement;
function show(name: string, value: string): void {
  facts.set(name, value);
  list.replaceChildren(
    ...[...facts].flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = k;
      dd.textContent = v;
      return [dt, dd];
    }),
  );
}

// Scene first, engine second: the page is never blank while 6 MB of WASM loads.
const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new Scene();
scene.background = new Color('#ECEDE6');
const floor = new Mesh(new PlaneGeometry(20, 20), new MeshStandardMaterial({ color: '#C8A06A', roughness: 0.7 }));
floor.rotateX(-Math.PI / 2);
floor.receiveShadow = true;
const sun = new DirectionalLight('#FFF1D6', 2.6);
sun.position.set(-2, 4, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
scene.add(floor, sun, new HemisphereLight('#FFFFFF', '#B99C74', 1.3));
const camera = new PerspectiveCamera(30, 1, 0.1, 50);
function resize(): void {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  camera.position.copy(simToWorld(1.3, -4.2, 1.05));
  camera.lookAt(simToWorld(0.1, 0, 0.68));
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

type Frame = Extract<FromWorker, { type: 'frame' }>;
let figure: Figure | null = null;
let frames: Frame[] = [];
let startedAt = 0;
let drawn = 0;
let fpsFrom = performance.now();

function draw(now: number): void {
  requestAnimationFrame(draw);
  if (figure && frames.length > 0) {
    // Draw 60 ms behind the physics, so there are always two states to blend between.
    const t = (now - startedAt) / 1000 - 0.06;
    while (frames.length > 2 && (frames[1] as Frame).t <= t) frames.shift();
    const a = frames[0] as Frame;
    const b = frames[1] ?? a;
    const span = b.t - a.t;
    figure.pose(a.qpos, b.qpos, span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0);
  }
  renderer.render(scene, camera);
  drawn++;
  if (now - fpsFrom > 1000) {
    show('Display', `${Math.round((drawn * 1000) / (now - fpsFrom))} fps`);
    drawn = 0;
    fpsFrom = now;
  }
}
requestAnimationFrame(draw);

function startWorker(onMessage: (m: FromWorker) => void): (m: ToWorker) => void {
  const w = new Worker(new URL('./workers/phase0.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<FromWorker>) => onMessage(e.data);
  w.onerror = (e) => show('Physics engine', `failed to load: ${e.message || 'please refresh'}`);
  return (m) => w.postMessage(m);
}

// ?workers=N overrides the count, for measuring.
const asked = Number(new URLSearchParams(location.search).get('workers'));
const workers = asked > 0 ? asked : Math.max(1, navigator.hardwareConcurrency - 2);
const speeds: number[] = [];
let seed = 1;
let currentRun = -1;
show('Physics engine', 'loading (about 6 MB)');

const senders = Array.from({ length: workers }, (_, i) =>
  startWorker((m) => {
    if (m.type === 'error') show('Physics engine', `error: ${m.message}`);
    else if (m.type === 'bench') {
      speeds.push(m.stepsPerSecond);
      if (speeds.length === workers) {
        const sum = speeds.reduce((a, b) => a + b, 0);
        show('Steps per second', `${speeds.map((s) => Math.round(s)).join(' + ')} = ${Math.round(sum)} (${Math.round(sum * 0.004)}x real time)`);
        document.body.dataset['bench'] = String(Math.round(sum));
        senders[0]?.({ type: 'sit', seed });
      }
    } else if (i !== 0) return;
    else if (m.type === 'ready') {
      show('Physics engine', `loaded in ${Math.round(m.loadMs)} ms, ${Math.round(m.heapMB)} MB each`);
      show('Workers', `${workers} (browser reports ${navigator.hardwareConcurrency} threads)`);
      void loadBones('close').then((bones) => scene.add((figure = new Figure('chair', m.info, bones)).root));
      senders[0]?.({ type: 'sit', seed });
    } else if (m.type === 'frame') {
      if (m.run !== currentRun) {
        currentRun = m.run;
        frames = [];
        startedAt = performance.now();
      }
      frames.push(m);
      show('Time', `${m.t.toFixed(1)} s`);
      show('Chair tilt', `${m.tilt.toFixed(2)}°`);
      show('Front legs up', `${Math.max(0, m.lift * 100).toFixed(1)} cm`);
      show('Contact', `${m.onSeat ? 'on the seat' : 'off the seat'}, ${m.feet} feet on the floor`);
      document.body.dataset['t'] = m.t.toFixed(2);
    }
  }),
);
for (const send of senders) send({ type: 'init' });

document.querySelector('#sit')?.addEventListener('click', () => senders[0]?.({ type: 'sit', seed: ++seed }));
let dropFrom = 18;
document.querySelector('#drop')?.addEventListener('click', () => {
  dropFrom = dropFrom === 15 ? 18 : 15; // one side of the balance angle, then the other
  senders[0]?.({ type: 'drop', deg: dropFrom });
});
document.querySelector('#bench')?.addEventListener('click', () => {
  speeds.length = 0;
  show('Steps per second', 'measuring…');
  for (const send of senders) send({ type: 'bench', seconds: 5 });
});
