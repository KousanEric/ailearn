// Phase 0 checks in Node: the model, sitting still for 10 s, the real balance angle, speed.
//   node scripts/phase0.ts
import loadMujoco from '@mujoco/mujoco';
import { ACTIONS, JOINTS, STEPS_PER_ACTION, TIMESTEP } from '../src/sim/chairModel.ts';
import { ChairSim } from '../src/sim/chairSim.ts';
import { Rng } from '../src/sim/det.ts';

const mj = await loadMujoco();
const sim = new ChairSim(mj);
const { model } = sim;
const total = (model.body_mass as Float64Array).reduce((a, b) => a + b, 0);
console.log(`MuJoCo ${mj.mj_versionString()}  nv ${model.nv}  actuators ${model.nu}  person + chair ${total.toFixed(2)} kg`);

// 1. Sitting still
console.log('\n1. Sitting still for 10 s, 20 seeds');
let ok = 0;
const worst = { tilt: 0, drift: 0, lift: 0, overlap: 0 };
for (let seed = 1; seed <= 20; seed++) {
  sim.reset(seed);
  const p0 = sim.pelvisPosition();
  let good = true;
  for (let i = 0; i < 500; i++) {
    sim.hold();
    const p = sim.pelvisPosition();
    worst.drift = Math.max(worst.drift, Math.hypot(p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]));
    worst.tilt = Math.max(worst.tilt, Math.abs(sim.chairTiltDeg()));
    worst.lift = Math.max(worst.lift, sim.frontLegHeight());
    worst.overlap = Math.max(worst.overlap, sim.deepestOverlap());
    const feet = sim.contact('foot_l_floor').found + sim.contact('foot_r_floor').found;
    good &&= sim.isFinite();
    good &&= sim.contact('pelvis_seat').found > 0;
    good &&= sim.contact('foot_l_floor').found > 0 && sim.contact('foot_r_floor').found > 0;
    good &&= sim.contact('person_floor').found === feet; // nothing but feet on the floor
  }
  if (good) ok++;
  else console.log(`   seed ${seed} did not hold`);
}
console.log(`   ${ok}/20 stayed on the seat with both feet, and only the feet, on the floor`);
console.log(
  `   worst case: chair tilt ${worst.tilt.toFixed(2)} deg, front legs up ${(worst.lift * 1000).toFixed(1)} mm, ` +
    `pelvis moved ${(worst.drift * 1000).toFixed(1)} mm, overlap ${(worst.overlap * 1000).toFixed(2)} mm`,
);

// 2. Balance angle: geometry, then checked by letting the physics fall one way or the other
sim.reset(0, false);
const com = sim.centreOfMass();
const chairX = (sim.data.qpos as Float64Array)[0] ?? 0;
const geometric = (Math.atan2(com[0] - chairX, com[2]) * 180) / Math.PI;
const fallsBack = (deg: number): boolean => {
  sim.reset(0, false);
  sim.tiltRigidly(deg);
  for (let i = 0; i < 75; i++) {
    sim.hold();
    if (sim.chairTiltDeg() > deg + 8) return true;
    if (sim.chairTiltDeg() < deg - 8) return false;
  }
  return sim.chairTiltDeg() > deg;
};
let lo = 5;
let hi = 35;
for (let i = 0; i < 12; i++) {
  const mid = (lo + hi) / 2;
  if (fallsBack(mid)) hi = mid;
  else lo = mid;
}
console.log('\n2. Balance angle in the sitting pose');
console.log(`   centre of mass ${(com[0] - chairX).toFixed(3)} m in front of the back legs, ${com[2].toFixed(3)} m high`);
console.log(`   geometry ${geometric.toFixed(1)} deg, physics ${((lo + hi) / 2).toFixed(1)} deg (falls forward at ${lo.toFixed(1)}, back at ${hi.toFixed(1)})`);

// 3. Speed
console.log('\n3. Speed, one thread');
const speed = (label: string, controlSteps: number, run: (i: number) => void): void => {
  const before = sim.totalSteps;
  const t = performance.now();
  for (let i = 0; i < controlSteps; i++) run(i);
  const s = (performance.now() - t) / 1000;
  const steps = sim.totalSteps - before;
  console.log(`   ${label}: ${Math.round(steps / s)} steps/s = ${((steps * TIMESTEP) / s).toFixed(0)}x real time`);
};
sim.reset(1);
speed('sitting still', 10000, () => sim.hold());
const rng = new Rng(7);
speed('flailing (random targets, new attempt every 3 s)', 10000, (i) => {
  if (i % 150 === 0) sim.reset(i);
  if (i % 10 === 0) {
    sim.setSymmetricTargets(ACTIONS.map((a) => (rng.range(JOINTS[a].min, JOINTS[a].max) * Math.PI) / 180));
  }
  sim.hold();
});
console.log(`   (1 control step = ${STEPS_PER_ACTION} physics steps)`);
sim.dispose();
