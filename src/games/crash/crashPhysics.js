import { clamp } from "../../platform/draw.js";

// Lab crash physics (SI units): a crumple-zone model for the vehicle plus a restraint model for the dummy.
// Pure and deterministic so the crash testing game and its tests share one source of truth.
export const G = 9.81;
export const KMH_TO_MS = 1 / 3.6;
const DT = 0.0002;
const SAMPLE_EVERY = 5; // record every 1 ms
const MAX_TIME = 0.5;
const DESIGN_SPEED = 64 * KMH_TO_MS;
const MOVING_BARRIER_MASS = 1800;

// mass kg, crush = usable front crumple length (m), sideCrush = door/sill structure depth (m).
export const TEST_VEHICLES = {
  sedan: { label: "Sedan", mass: 1400, crush: 0.65, sideCrush: 0.26 },
  sports: { label: "Sports car", mass: 1250, crush: 0.5, sideCrush: 0.22 },
  suv: { label: "SUV", mass: 2000, crush: 0.8, sideCrush: 0.3 },
  pickup: { label: "Pickup", mass: 2300, crush: 0.85, sideCrush: 0.32 },
  truck: { label: "Heavy truck", mass: 4500, crush: 1.2, sideCrush: 0.38 },
};

// force: share of the structure engaged, crush: usable length factor, intrusion: extra footwell intrusion (m).
export const BARRIERS = {
  wall: { label: "Rigid wall (full width)", force: 1, crush: 1, intrusion: 0 },
  offset: { label: "Offset barrier (40%)", force: 0.55, crush: 0.85, intrusion: 0.03 },
  pole: { label: "Pole (narrow object)", force: 0.28, crush: 0.9, intrusion: 0.02 },
  side: { label: "Side impact (moving barrier)", force: 1, crush: 1, intrusion: 0 },
};

export const vehicleOptions = Object.entries(TEST_VEHICLES).map(([value, v]) => ({ value, label: v.label }));
export const barrierOptions = Object.entries(BARRIERS).map(([value, b]) => ({ value, label: b.label }));

// 1-D crush integration. Returns the vehicle deceleration history (m/s^2, 1 ms samples) and crush depth.
export function simulateImpact({ mass, speed, crush, force = 1, barrierMass = Infinity }) {
  const plateau = (0.5 * mass * DESIGN_SPEED * DESIGN_SPEED) / crush;
  const reduced = 1 / mass + (Number.isFinite(barrierMass) ? 1 / barrierMass : 0);
  const rampLength = 0.08;
  let x = 0, v = speed, t = 0, step = 0, peakCrush = 0;
  const accel = [];
  while (v > 0 && t < MAX_TIME) {
    const f = force * plateau * Math.min(x / rampLength, 1) + (x > crush ? force * plateau * 40 * (x - crush) : 0);
    v -= f * reduced * DT;
    x += v * DT;
    peakCrush = Math.max(peakCrush, x);
    t += DT;
    if (step++ % SAMPLE_EVERY === 0) accel.push({ t, a: f / mass, x });
  }
  return { accel, crush: peakCrush, duration: t };
}

// Dummy kinematics relative to the cabin under the cabin deceleration pulse.
export function simulateDummy(pulse, { seatbelt = true, airbag = true } = {}) {
  const dummyMass = 78, slack = 0.04, gap = 0.3, dt = 0.001;
  let r = 0, rv = 0, deployed = false, maxR = 0;
  const chest = [];
  let prevA = 0;
  // After the cabin stops the dummy keeps moving and loads the restraints/interior (second collision).
  const samples = [...pulse, ...Array.from({ length: 150 }, () => ({ a: 0 }))];
  for (let i = 0; i < samples.length; i++) {
    const cabin = samples[i].a;
    if (!deployed && cabin > 10 * G) deployed = true;
    if (i >= pulse.length && rv <= 0 && r === 0) break;
    let f = 0;
    if (seatbelt && r > slack) f += Math.min(90000 * (r - slack) + 900 * Math.max(rv, 0), 20000);
    if (airbag && deployed && r > 0.08) f += 45000 * (r - 0.08) + 600 * Math.max(rv, 0);
    if (r > gap) f += 400000 * (r - gap);
    const a = f / dummyMass;
    rv += (cabin - a) * dt;
    r = Math.max(0, r + rv * dt);
    if (r === 0 && rv < 0) rv = 0;
    maxR = Math.max(maxR, r);
    prevA = a;
    chest.push(a / G);
  }
  return { chest, travel: maxR, finalA: prevA };
}

// Head Injury Criterion over 15 ms windows from 1 ms acceleration samples (in g).
export function hic15(gSamples) {
  const win = 15;
  let best = 0;
  for (let i = 0; i < gSamples.length; i++) {
    let sum = 0;
    for (let j = i; j < Math.min(gSamples.length, i + win); j++) {
      sum += gSamples[j];
      const n = j - i + 1;
      const avg = sum / n;
      best = Math.max(best, n * 0.001 * Math.pow(avg, 2.5));
    }
  }
  return best;
}

// Highest acceleration sustained for 3 ms (the standard chest criterion).
export function peak3ms(gSamples) {
  let best = 0;
  for (let i = 0; i + 2 < gSamples.length; i++) best = Math.max(best, Math.min(gSamples[i], gSamples[i + 1], gSamples[i + 2]));
  return best;
}

export const starsFor = (rating) => (rating >= 85 ? 5 : rating >= 70 ? 4 : rating >= 55 ? 3 : rating >= 40 ? 2 : rating >= 20 ? 1 : 0);

// Full crash test. speedKmh is the impact speed; returns metrics, rating and a replay profile.
export function runCrashTest({ vehicle = "sedan", barrier = "wall", speedKmh = 56, seatbelt = true, airbag = true } = {}) {
  const spec = TEST_VEHICLES[vehicle] ?? TEST_VEHICLES.sedan;
  const bar = BARRIERS[barrier] ?? BARRIERS.wall;
  const speed = clamp(Number(speedKmh) || 0, 5, 150) * KMH_TO_MS;
  const side = barrier === "side";
  const crushLen = (side ? spec.sideCrush : spec.crush) * bar.crush;
  const sim = simulateImpact({ mass: spec.mass, speed, crush: crushLen, force: bar.force, barrierMass: side ? MOVING_BARRIER_MASS : Infinity });
  const pulse = sim.accel.map((s) => ({ a: s.a }));
  const dummy = simulateDummy(pulse, { seatbelt: seatbelt && !side, airbag });
  const headScale = airbag ? 0.95 : 1.25;
  const headG = dummy.chest.map((g) => g * headScale);
  const hic = hic15(headG);
  const chestG = peak3ms(dummy.chest);
  const intrusion = Math.max(0, sim.crush - crushLen) * 0.6 + (sim.crush > 0.2 * crushLen ? bar.intrusion : 0);
  const injury = { head: clamp(hic / 1000, 0, 1), chest: clamp((chestG - 20) / 70, 0, 1), legs: clamp(intrusion / 0.3, 0, 1) };
  const worst = Math.max(injury.head, injury.chest, injury.legs);
  const mean = (injury.head + injury.chest + injury.legs) / 3;
  const rating = Math.round(100 * (1 - (0.5 * worst + 0.5 * mean)));
  const peakG = Math.max(0, ...sim.accel.map((s) => s.a)) / G;
  return {
    vehicle, barrier, speedKmh: Math.round(speed / KMH_TO_MS), seatbelt, airbag,
    crush: sim.crush, crushLimit: crushLen, intrusion, peakG, hic, chestG, injury, rating, stars: starsFor(rating),
    duration: sim.duration, points: Math.round(rating * (0.5 + speed / KMH_TO_MS / 100)),
    profile: resample(sim.accel, dummy.chest, 48),
  };
}

function resample(accel, chest, n) {
  const out = { crush: [], decel: [], dummy: [] };
  for (let i = 0; i < n; i++) {
    const k = Math.min(accel.length - 1, Math.round((i / (n - 1)) * (accel.length - 1)));
    out.crush.push(Number((accel[k]?.x ?? 0).toFixed(3)));
    out.decel.push(Number(((accel[k]?.a ?? 0) / G).toFixed(1)));
    out.dummy.push(Number((chest[k] ?? 0).toFixed(1)));
  }
  return out;
}
