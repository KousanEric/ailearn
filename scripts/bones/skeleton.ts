// The bones of the teaching skeleton, one shape per moving part of the physics model.
// All numbers are metres in the frame of that part: x forwards, y to the figure's left, z up.
// The outside follows the simple shapes the physics uses, so contact looks like contact:
// the sitting bones touch the seat, the spine touches the backrest, the soles touch the floor.
import { LEN } from '../../src/sim/chairModel.ts';
import { type P, type Shape, ball, both, carve, curve, drum, egg, join, melt, path, plate, rod, smooth } from './shapes.ts';

/** Where the front of the spine runs, by height above the waist joint. */
const SPINE: readonly (readonly [number, number])[] = [[-0.02, -0.04], [0.06, -0.044], [0.14, -0.058], [0.22, -0.07], [0.3, -0.066], [0.37, -0.047], [0.43, -0.03], [0.53, -0.016]];
const spineX = (z: number): number => {
  let i = 1;
  while (i < SPINE.length - 1 && z > SPINE[i]![0]) i++;
  const [z0, x0] = SPINE[i - 1]!;
  const [z1, x1] = SPINE[i]!;
  const t = Math.max(0, Math.min(1, (z - z0) / (z1 - z0)));
  return x0 + (x1 - x0) * t;
};
const vertebra = (x: number, z: number, radius: number, half: number, back: number, side: number): Shape =>
  melt(
    0.004,
    drum([x, 0, z], radius, half, 0.003),
    both(rod([x - radius * 0.7, 0.006, z], [x - radius - 0.007, 0.005, z - 0.002], 0.0032)),
    rod([x - radius - 0.006, 0, z - 0.001], [x - radius - back, 0, z - 0.012], 0.0036, 0.003),
    both(rod([x - radius - 0.002, 0.006, z], [x - radius - 0.004, side, z + 0.002], 0.0036, 0.0032)),
  );

function skull(): Shape {
  const bone = both(
    melt(
      0.014,
      egg([-0.012, 0, 0.045], [0.091, 0.071, 0.075]),
      egg([0.028, 0, 0.05], [0.057, 0.058, 0.055]),
      rod([0.072, 0.01, 0.0285], [0.056, 0.045, 0.026], 0.0072, 0.0062),
      rod([0.063, 0.036, -0.0165], [0.046, 0.053, -0.0135], 0.0078, 0.0055),
      rod([0.052, 0.05, 0.022], [0.05, 0.051, -0.012], 0.0045, 0.0048),
      egg([0.05, 0, -0.022], [0.034, 0.031, 0.026]),
      rod([0.075, 0, 0.021], [0.0835, 0, 0.004], 0.0052, 0.0032),
    ),
  );
  const eyes = both(egg([0.08, 0.0315, 0.0055], [0.031, 0.0178, 0.0168]));
  const nose = both(egg([0.09, 0.0055, -0.013], [0.02, 0.0062, 0.0125]));
  const temples = both(egg([0.043, 0.078, 0.012], [0.03, 0.017, 0.032]));
  const arch = both(curve([[0.048, 0.053, -0.0135, 0.005], [0.032, 0.063, -0.0125, 0.0042], [0.008, 0.065, -0.008, 0.0045], [-0.012, 0.06, -0.004, 0.006]]));
  const jaw = both(
    melt(
      0.01,
      curve([[0.004, 0.055, -0.014, 0.0065], [0.0, 0.052, -0.04, 0.0075], [0.006, 0.047, -0.063, 0.008], [0.04, 0.033, -0.078, 0.0085], [0.072, 0.014, -0.084, 0.0095], [0.077, 0, -0.085, 0.0095]]),
      curve([[0.02, 0.05, -0.026, 0.0045], [0.017, 0.048, -0.05, 0.006], [0.045, 0.031, -0.063, 0.006], [0.07, 0.013, -0.066, 0.006], [0.074, 0, -0.066, 0.006]]),
      plate([0.004, 0.053, -0.03], [0.02, 0.05, -0.034], [0.018, 0.045, -0.066], 0.004),
    ),
  );
  const teeth: Shape[] = [];
  for (let i = 0; i < 7; i++) {
    const a = 0.11 + i * 0.205;
    const x = 0.042 + 0.0385 * Math.cos(a);
    const y = 0.0285 * Math.sin(a);
    const lift = 0.0016 * (i / 6) ** 2; // the corners of the mouth are a little higher: friendlier
    teeth.push(egg([x, y, -0.0455 + lift], [0.0046, 0.0043, 0.0078]), egg([x - 0.0012, y * 0.97, -0.0585 + lift], [0.0043, 0.004, 0.0072]));
  }
  const allTeeth = both(join(...teeth));
  return (x, y, z) => {
    let d = carve(bone(x, y, z), temples(x, y, z), 0.014);
    d = carve(d, eyes(x, y, z), 0.005);
    d = carve(d, nose(x, y, z), 0.004);
    d = smooth(d, arch(x, y, z), 0.006);
    d = Math.min(d, jaw(x, y, z));
    return smooth(d, allTeeth(x, y, z), 0.0025);
  };
}

function chest(): Shape {
  const parts: Shape[] = [];
  for (let i = 0; i < 3; i++) parts.push(vertebra(spineX(0.026 + i * 0.031), 0.026 + i * 0.031, 0.0195, 0.0125, 0.026, 0.034));
  const RIB_Z: number[] = [];
  for (let i = 0; i < 12; i++) {
    const z = 0.378 - i * 0.0244; // from the top down
    RIB_Z.push(z);
    parts.push(vertebra(spineX(z), z, 0.0145 + i * 0.0003, 0.0098, 0.021, 0.024));
  }
  for (let i = 0; i < 7; i++) {
    const z = 0.401 + i * 0.0172;
    parts.push(vertebra(spineX(z), z, 0.0115, 0.0068, 0.02, 0.019));
  }
  // Discs: one softer, thinner column that holds the vertebrae together.
  parts.push(path(Array.from({ length: 24 }, (_, i) => { const z = 0.012 + (i * 0.502) / 23; return [spineX(z), 0, z, z > 0.39 ? 0.0085 : 0.0118] as const; })));

  const HALF_WIDTH = [0.058, 0.082, 0.099, 0.111, 0.119, 0.124, 0.127, 0.128, 0.125, 0.118, 0.106, 0.09];
  const breastX = (z: number): number => 0.056 + 0.036 * Math.min(1, Math.max(0, (0.352 - z) / 0.12));
  for (let i = 0; i < 12; i++) {
    const z0 = RIB_Z[i]!;
    const w = HALF_WIDTH[i]!;
    const end = i < 7 ? 0.342 - i * 0.0215 : 0.2 - (i - 7) * 0.02; // height where it meets the breastbone
    const front = breastX(end) - (i > 6 ? (i - 6) * 0.007 : 0);
    const back = spineX(z0) - 0.028;
    const cx = (front + back) / 2;
    const depth = (front - back) / 2;
    const low = Math.min(end, z0 - 0.022 - Math.min(i, 7) * 0.0062) - (i > 3 ? 0.006 : 0);
    const last = i === 11 ? 0.42 : i === 10 ? 0.55 : i > 6 ? 0.83 - (i - 7) * 0.035 : 1;
    const from = Math.PI - Math.asin(0.2);
    const to = Math.asin(Math.min(0.9, 0.014 / w));
    const points: [number, number, number, number][] = [];
    for (let k = 0; k <= 16; k++) {
      const s = (k / 16) * last;
      const a = from + (to - from) * s;
      const down = Math.min(1, s / 0.78);
      const up = Math.max(0, (s - 0.78) / 0.22);
      const z = z0 + (low - z0) * (down * down * (3 - 2 * down)) + (end - low) * up * up * (3 - 2 * up);
      points.push([cx + depth * Math.cos(a), w * Math.sin(a), z, k === 0 ? 0.0055 : 0.0044]);
    }
    if (i > 6 && i < 10) {
      // The lower ribs lean on the one above, which gives the arch below the breastbone.
      const a = to + (from - to) * 0.17;
      points.push([breastX(end) - 0.012 - (i - 7) * 0.006, w * Math.sin(a) * (0.62 + (i - 7) * 0.12), end + 0.006, 0.004]);
    }
    parts.push(both(path(points, 0.72)));
  }
  parts.push(
    melt(
      0.008,
      both(rod([breastX(0.352), 0.012, 0.35], [breastX(0.322) + 0.002, 0.005, 0.322], 0.0085, 0.007)),
      both(rod([breastX(0.322) + 0.002, 0.006, 0.322], [breastX(0.21) + 0.002, 0.007, 0.212], 0.0065, 0.0075)),
      rod([breastX(0.21) + 0.002, 0, 0.206], [breastX(0.18), 0, 0.182], 0.0055, 0.003),
    ),
  );
  const shoulderZ = LEN.hipToShoulder - 0.1;
  const blade = both(
    melt(
      0.01,
      curve([[0.06, 0.017, 0.362, 0.0085], [0.064, 0.055, 0.372, 0.0058], [0.03, 0.115, 0.392, 0.0055], [-0.008, 0.158, 0.404, 0.0065], [-0.016, 0.176, 0.409, 0.006]]),
      plate([-0.082, 0.072, 0.352], [-0.093, 0.082, 0.21], [-0.026, 0.155, shoulderZ - 0.018], 0.0036),
      curve([[-0.092, 0.078, 0.332, 0.0035], [-0.078, 0.122, 0.366, 0.0055], [-0.045, 0.17, 0.404, 0.0065], [-0.014, 0.188, 0.414, 0.007]]),
      path([[-0.093, 0.082, 0.21, 0.0045], [-0.062, 0.12, 0.3, 0.005], [-0.024, 0.156, shoulderZ - 0.012, 0.007]]),
      egg([-0.012, 0.162, shoulderZ], [0.0125, 0.0075, 0.0175]),
      rod([-0.03, 0.142, shoulderZ + 0.006], [0.012, 0.148, shoulderZ + 0.004], 0.006, 0.005),
    ),
  );
  parts.push(blade);
  const all = join(...parts);
  return all;
}

function pelvis(): Shape {
  const top: P = [0.002, 0.086, 0.026];
  const crest: readonly P[] = [[0.056, 0.116, 0.066], [0.044, 0.131, 0.093], [0.012, 0.138, 0.113], [-0.028, 0.124, 0.119], [-0.058, 0.093, 0.107], [-0.076, 0.055, 0.083]];
  const wing = [
    ...crest.slice(1).map((c, i) => plate(top, crest[i]!, c, 0.0036)),
    plate(top, crest[5]!, [-0.058, 0.05, 0.038], 0.0045),
    curve(crest.map((c) => [...c, 0.0062] as const), 4),
  ];
  const side = melt(
    0.012,
    ...wing,
    ball([0, 0.078, 0], 0.0315),
    path([[-0.012, 0.076, -0.018, 0.015], [-0.03, 0.062, -0.05, 0.0125], [-0.026, 0.056, -0.0625, 0.0125]]),
    path([[-0.022, 0.053, -0.064, 0.0095], [0.018, 0.026, -0.048, 0.0065], [0.042, 0.009, -0.026, 0.009]]),
    path([[0.018, 0.07, 0.004, 0.0105], [0.04, 0.03, 0.006, 0.0075], [0.048, 0.009, -0.01, 0.0095]]),
  );
  const cup = ball([0, 0.094, 0], 0.0262);
  const holes = both(join(...[0, 1, 2, 3].map((i) => ball([-0.047 - i * 0.0075, 0.0155 - i * 0.0018, 0.062 - i * 0.0185], 0.0042))));
  const sacrum = melt(
    0.012,
    both(path([[-0.054, 0.018, 0.076, 0.021], [-0.071, 0.012, 0.035, 0.0135], [-0.078, 0.004, 0.0, 0.0085], [-0.074, 0, -0.022, 0.006], [-0.064, 0, -0.038, 0.004]])),
    both(rod([-0.058, 0.02, 0.07], [-0.066, 0.05, 0.068], 0.017, 0.012)),
    rod([-0.078, 0, 0.075], [-0.094, 0, 0.02], 0.005, 0.0035),
  );
  const last = vertebra(-0.043, 0.104, 0.0205, 0.0115, 0.022, 0.034);
  return (x, y, z) => {
    const a = Math.abs(y);
    const hip = carve(side(x, a, z), cup(x, a, z), 0.004);
    return Math.min(smooth(hip, carve(sacrum(x, y, z), holes(x, y, z), 0.003), 0.005), last(x, y, z));
  };
}

function thigh(): Shape {
  const L = LEN.thigh;
  const femur = melt(
    0.016,
    rod([0, 0.012, -0.004], [-0.004, 0.041, -0.026], 0.0125, 0.0145),
    egg([-0.008, 0.046, -0.018], [0.016, 0.0125, 0.021]),
    curve([[-0.004, 0.041, -0.035, 0.0155], [0.004, 0.034, -0.12, 0.0128], [0.0075, 0.022, -0.22, 0.0122], [0.002, 0.008, -0.33, 0.0138], [-0.002, 0.001, -L + 0.035, 0.018]], 5),
    egg([-0.004, 0.023, -L + 0.006], [0.0245, 0.0145, 0.0225]),
    egg([-0.004, -0.023, -L + 0.006], [0.0245, 0.0145, 0.0225]),
  );
  const head = ball([0, 0, 0], 0.0228);
  const groove = egg([-0.024, 0, -L - 0.008], [0.026, 0.0085, 0.022]);
  const kneecap = egg([0.0315, 0.001, -L - 0.0145], [0.0085, 0.0175, 0.0185]);
  return (x, y, z) => Math.min(smooth(carve(femur(x, y, z), groove(x, y, z), 0.007), head(x, y, z), 0.005), kneecap(x, y, z));
}

function shank(): Shape {
  const L = LEN.shank;
  const tibia = melt(
    0.014,
    egg([-0.002, 0.019, -0.031], [0.021, 0.0175, 0.0095]),
    egg([-0.002, -0.019, -0.031], [0.021, 0.0175, 0.0095]),
    egg([0.017, 0, -0.056], [0.008, 0.0095, 0.016]),
    curve([[-0.002, -0.002, -0.05, 0.021], [0.002, -0.004, -0.1, 0.0145], [0.004, -0.005, -0.2, 0.0112], [0.002, -0.004, -0.31, 0.0102], [0, -0.002, -L + 0.03, 0.0145], [0, -0.001, -L + 0.02, 0.0165]], 5),
    egg([0.001, -0.021, -L + 0.004], [0.0105, 0.0065, 0.0165]),
  );
  const fibula = melt(
    0.008,
    egg([-0.014, 0.03, -0.052], [0.0085, 0.0075, 0.0115]),
    curve([[-0.014, 0.03, -0.06, 0.0055], [-0.012, 0.027, -0.2, 0.0048], [-0.008, 0.023, -0.33, 0.0048], [-0.004, 0.0235, -L + 0.02, 0.0065]], 5),
    egg([-0.003, 0.0245, -L - 0.004], [0.0095, 0.006, 0.0175]),
  );
  return join(tibia, fibula);
}

function foot(): Shape {
  const sole = -LEN.ankleHeight;
  const heel = melt(
    0.008,
    egg([-0.043, 0.002, sole + 0.0255], [0.0225, 0.0165, 0.0252]),
    rod([-0.04, 0.003, sole + 0.029], [0.012, 0.006, sole + 0.027], 0.0165, 0.0125),
    egg([0.003, 0, -0.0125], [0.021, 0.0155, 0.0115]),
    rod([0.008, -0.004, -0.018], [0.027, -0.007, -0.025], 0.0115, 0.0105),
  );
  const middle = melt(0.004, egg([0.04, -0.01, -0.029], [0.0105, 0.0165, 0.0135]), egg([0.034, 0.013, -0.038], [0.0145, 0.0115, 0.0115]), egg([0.056, -0.018, -0.033], [0.0095, 0.0085, 0.0125]), egg([0.056, -0.003, -0.032], [0.009, 0.0075, 0.011]), egg([0.055, 0.0105, -0.036], [0.009, 0.007, 0.0095]));
  const rays: Shape[] = [];
  // From the big toe (inside, right for a left foot) to the little toe.
  const bases: P[] = [[0.066, -0.0195, -0.036], [0.066, -0.006, -0.034], [0.064, 0.004, -0.036], [0.06, 0.0145, -0.041], [0.053, 0.0245, -0.047]];
  const heads: P[] = [[0.131, -0.0265, sole + 0.0105], [0.134, -0.0085, sole + 0.0085], [0.129, 0.0065, sole + 0.008], [0.121, 0.0205, sole + 0.0075], [0.11, 0.0335, sole + 0.0075]];
  const tips = [0.189, 0.187, 0.177, 0.163, 0.147];
  bases.forEach((b, i) => {
    const h = heads[i]!;
    const r = i === 0 ? 0.0068 : 0.0044;
    const end = tips[i]!;
    const out = i === 0 ? -0.022 : h[1] * 1.13;
    const at = (t: number, up: number): P => [h[0] + (end - h[0]) * t, h[1] + (out - h[1]) * t, sole + up];
    rays.push(
      melt(0.005, rod(b, h, r, r * 0.92), ball(b, r * 1.35), ball(h, i === 0 ? 0.0105 : 0.0072)),
      melt(0.003, rod(at(0.2, r + 0.003), at(0.52, r + 0.003), r * 0.95, r * 0.85), ball(at(0.2, r + 0.0035), r * 1.25), ball(at(0.5, r + 0.0028), r * 1.1)),
      ...(i === 0
        ? [melt(0.003, rod(at(0.64, r + 0.002), at(0.88, r), r * 0.95, r * 0.9), egg(at(0.93, r * 0.95), [0.0065, 0.0075, 0.005]))]
        : [rod(at(0.63, r + 0.002), at(0.76, r + 0.0012), r * 0.9, r * 0.85), melt(0.002, rod(at(0.86, r + 0.0005), at(0.97, r), r * 0.8, r * 0.8))]),
    );
  });
  return join(heel, middle, ...rays);
}

function upperArm(): Shape {
  const L = LEN.upperArm;
  // The socket of the shoulder blade is inside (right for a left arm).
  const humerus = melt(
    0.012,
    egg([0.006, 0.012, -0.004], [0.0165, 0.0115, 0.0185]),
    curve([[0.001, 0.006, -0.02, 0.0165], [0.001, 0.006, -0.06, 0.0118], [0.001, 0.003, -0.16, 0.0102], [0, 0.001, -0.25, 0.0105], [0, 0, -L + 0.022, 0.0125]], 5),
    egg([-0.001, 0.021, -L + 0.014], [0.0085, 0.0095, 0.0125]),
    egg([-0.001, -0.022, -L + 0.013], [0.0085, 0.0105, 0.0115]),
    rod([0, -0.016, -L + 0.002], [0, 0.018, -L + 0.002], 0.0108, 0.0098),
  );
  const head = ball([0, -0.004, 0], 0.0212);
  const dent = egg([-0.0145, -0.002, -L + 0.015], [0.0095, 0.011, 0.0115]);
  return (x, y, z) => smooth(carve(humerus(x, y, z), dent(x, y, z), 0.005), head(x, y, z), 0.005);
}

function forearm(): Shape {
  const W = LEN.forearm;
  const ulna = melt(
    0.008,
    egg([-0.0165, -0.006, -0.002], [0.0085, 0.0105, 0.0165]),
    rod([-0.014, -0.006, -0.016], [-0.004, -0.007, -0.026], 0.0105, 0.0105),
    rod([0.008, -0.006, -0.02], [-0.004, -0.007, -0.03], 0.005, 0.0095),
    curve([[-0.006, -0.007, -0.03, 0.0098], [-0.011, -0.009, -0.11, 0.0066], [-0.012, -0.007, -0.19, 0.0054], [-0.0115, -0.004, -W + 0.012, 0.0066]], 5),
    egg([-0.013, -0.004, -W + 0.004], [0.006, 0.006, 0.0085]),
  );
  const radius = melt(
    0.008,
    drum([0.003, 0.0145, -0.021], 0.0108, 0.0058, 0.0025),
    curve([[0.003, 0.0145, -0.025, 0.0072], [0.0065, 0.013, -0.07, 0.0066], [0.0125, 0.011, -0.13, 0.0068], [0.012, 0.007, -0.2, 0.0078], [0.0095, 0.004, -W + 0.014, 0.0105]], 5),
    egg([0.0095, 0.003, -W + 0.008], [0.0135, 0.0098, 0.0095]),
  );
  // Hand: palm towards the body, thumb forwards, fingers relaxed and slightly bent.
  const wrist: Shape[] = [];
  for (const [x, z] of [[0.0165, 0.0075], [0.005, 0.0065], [-0.0065, 0.0085], [0.019, 0.0195], [0.0075, 0.0205], [-0.0045, 0.021]] as const) wrist.push(egg([x, 0.001, -W - z], [0.0072, 0.0078, 0.0068]));
  const fingers: Shape[] = [];
  const lengths = [0.094, 0.103, 0.096, 0.077];
  for (let i = 0; i < 4; i++) {
    const x0 = 0.018 - i * 0.0082;
    const x1 = 0.0265 - i * 0.0175;
    const knuckle: P = [x1, 0.002, -W - 0.086 + i * 0.0028 + (i === 1 ? -0.003 : 0)];
    fingers.push(melt(0.004, rod([x0, 0.001, -W - 0.03], knuckle, 0.0042, 0.0044), ball(knuckle, 0.0066), ball([x0, 0.001, -W - 0.031], 0.0058)));
    let at = knuckle;
    let bend = 0.1;
    for (const [share, r] of [[0.46, 0.0044], [0.3, 0.0039], [0.22, 0.0034]] as const) {
      const l = lengths[i]! * share;
      const lean = (1.2 - i) * 0.055;
      const dir: P = [Math.sin(lean), -Math.sin(bend) * Math.cos(lean), -Math.cos(bend) * Math.cos(lean)];
      const go = (k: number): P => [at[0] + dir[0] * k, at[1] + dir[1] * k, at[2] + dir[2] * k];
      fingers.push(melt(0.003, rod(go(0.008), go(l - 0.002), r, r * 0.88), ball(go(0.0085), r * 1.28), ball(go(l - 0.003), r * 1.12)));
      at = go(l);
      bend += 0.24;
    }
  }
  fingers.push(
    melt(0.004, rod([0.024, -0.002, -W - 0.026], [0.046, -0.013, -W - 0.058], 0.0052, 0.005), ball([0.0465, -0.013, -W - 0.0585], 0.0068), ball([0.0245, -0.002, -W - 0.027], 0.0068)),
    melt(0.003, rod([0.0505, -0.015, -W - 0.067], [0.058, -0.02, -W - 0.09], 0.0048, 0.0044), ball([0.0503, -0.015, -W - 0.0672], 0.006), ball([0.058, -0.02, -W - 0.0905], 0.0054)),
    rod([0.0597, -0.0215, -W - 0.0985], [0.0632, -0.025, -W - 0.113], 0.0045, 0.0036),
  );
  return join(ulna, radius, ...wrist, ...fingers);
}

export interface Part {
  body: string;
  shape: Shape;
  /** Box around the part: smallest and largest x, y, z. */
  box: readonly [P, P];
  /** Size of the mesh cells for the close-up and for the crowd, in metres. */
  cell: readonly [number, number];
}
/** Right limbs are mirror images of these left ones. */
export const PARTS: readonly Part[] = [
  { body: 'head', shape: skull(), box: [[-0.12, -0.09, -0.11], [0.11, 0.09, 0.135]], cell: [0.0032, 0.0105] },
  { body: 'chest', shape: chest(), box: [[-0.14, -0.21, -0.01], [0.115, 0.21, 0.53]], cell: [0.0041, 0.0115] },
  { body: 'pelvis', shape: pelvis(), box: [[-0.12, -0.16, -0.09], [0.08, 0.16, 0.14]], cell: [0.0042, 0.0125] },
  { body: 'thigh_l', shape: thigh(), box: [[-0.05, -0.05, -LEN.thigh - 0.045], [0.06, 0.075, 0.035]], cell: [0.0036, 0.0125] },
  { body: 'shank_l', shape: shank(), box: [[-0.04, -0.05, -LEN.shank - 0.035], [0.04, 0.05, -0.01]], cell: [0.0036, 0.012] },
  { body: 'foot_l', shape: foot(), box: [[-0.08, -0.05, -0.075], [0.205, 0.055, 0.005]], cell: [0.0027, 0.0105] },
  { body: 'upper_arm_l', shape: upperArm(), box: [[-0.035, -0.045, -LEN.upperArm - 0.02], [0.035, 0.045, 0.03]], cell: [0.0036, 0.012] },
  { body: 'forearm_l', shape: forearm(), box: [[-0.045, -0.08, -LEN.forearm - LEN.hand - 0.02], [0.08, 0.04, 0.025]], cell: [0.0025, 0.0095] },
];
