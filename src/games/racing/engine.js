// Pure game logic (no DOM). Coordinates are percentages of the stage (x: width, y: height).
export const ROAD = { left: 18, width: 64, lanes: 4 };
export const CAR = { w: 11, h: 12.5 };
export const PLAYER_Y = 80;
export const SPEED = { min: 40, max: 240, start: 100, accel: 70, brake: 110 };
export const SCROLL_PER_KMH = 0.5; // stage-% scrolled per second per km/h
export const COLORS = ["red", "yellow", "green", "purple", "orange", "white"];

const LANE_W = ROAD.width / ROAD.lanes;
const STEER = 62; // stage-% per second
const MIN_X = ROAD.left + 1;
const MAX_X = ROAD.left + ROAD.width - CAR.w - 1;
const HIT = 0.18; // hitbox shrink so near misses feel fair

export const levelFor = (score) => Math.min(1 + Math.floor(score / 100), 12);
export const laneX = (lane) => ROAD.left + lane * LANE_W + (LANE_W - CAR.w) / 2;

export function createState() {
  return {
    playerX: ROAD.left + ROAD.width / 2 - CAR.w / 2,
    tilt: 0,
    speed: SPEED.start,
    distance: 0, // metres
    score: 0,
    level: 1,
    scroll: 0, // total stage-% scrolled
    spawnAcc: 0,
    nextId: 1,
    enemies: [],
    over: false,
  };
}

// Validate a saved snapshot; returns a safe state or null.
export function restoreState(raw) {
  if (!raw || typeof raw !== "object") return null;
  const fin = (v) => typeof v === "number" && Number.isFinite(v);
  if (![raw.playerX, raw.speed, raw.distance, raw.scroll].every(fin) || !Array.isArray(raw.enemies)) return null;
  const s = createState();
  s.playerX = Math.min(Math.max(raw.playerX, MIN_X), MAX_X);
  s.speed = Math.min(Math.max(raw.speed, SPEED.min), SPEED.max);
  s.distance = Math.max(raw.distance, 0);
  s.scroll = Math.max(raw.scroll, 0);
  s.score = Math.floor(s.distance / 5);
  s.level = levelFor(s.score);
  s.enemies = raw.enemies
    .filter((e) => e && [e.lane, e.y, e.speed].every(fin) && e.lane >= 0 && e.lane < ROAD.lanes)
    .map((e) => ({
      id: s.nextId++,
      lane: Math.floor(e.lane),
      x: laneX(Math.floor(e.lane)),
      y: e.y,
      speed: e.speed,
      color: COLORS.includes(e.color) ? e.color : COLORS[0],
    }));
  return s;
}

export function snapshot(s) {
  return {
    playerX: s.playerX,
    speed: s.speed,
    distance: s.distance,
    scroll: s.scroll,
    enemies: s.enemies.map(({ lane, y, speed, color }) => ({ lane, y, speed, color })),
  };
}

function trySpawn(s, rand) {
  const lanes = [0, 1, 2, 3].sort(() => rand() - 0.5);
  const crowded = s.enemies.filter((e) => e.y < 24).length;
  if (crowded >= ROAD.lanes - 1) return;
  for (const lane of lanes) {
    if (s.enemies.some((e) => e.lane === lane && e.y < 32)) continue;
    const base = 35 + s.level * 4 + rand() * 25;
    s.enemies.push({
      id: s.nextId++,
      lane,
      x: laneX(lane),
      y: -CAR.h - 1,
      speed: Math.min(base, 150),
      color: COLORS[Math.floor(rand() * COLORS.length)],
    });
    return;
  }
}

export function collides(s) {
  const pw = CAR.w * (1 - HIT), ph = CAR.h * (1 - HIT);
  const px = s.playerX + (CAR.w - pw) / 2, py = PLAYER_Y + (CAR.h - ph) / 2;
  return s.enemies.some((e) => {
    const ex = e.x + (CAR.w - pw) / 2, ey = e.y + (CAR.h - ph) / 2;
    return px < ex + pw && px + pw > ex && py < ey + ph && py + ph > ey;
  });
}

// input: { left, right, up, down } booleans. Mutates and returns s.
export function step(s, dt, input, rand = Math.random) {
  if (s.over) return s;
  if (input.up) s.speed += SPEED.accel * dt;
  if (input.down) s.speed -= SPEED.brake * dt;
  s.speed = Math.min(Math.max(s.speed, SPEED.min), SPEED.max);

  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  s.playerX = Math.min(Math.max(s.playerX + dir * STEER * dt, MIN_X), MAX_X);
  s.tilt = dir;

  const scrolled = s.speed * SCROLL_PER_KMH * dt;
  s.scroll += scrolled;
  s.distance += (s.speed / 3.6) * dt;
  s.score = Math.floor(s.distance / 5);
  s.level = levelFor(s.score);

  s.spawnAcc += scrolled;
  const gap = Math.max(26, 62 - s.level * 3);
  if (s.spawnAcc >= gap) {
    s.spawnAcc = 0;
    trySpawn(s, rand);
  }

  for (const e of s.enemies) e.y += (s.speed - e.speed) * SCROLL_PER_KMH * dt;
  // A car can't drive through the one ahead of it in the same lane.
  const byLane = [...s.enemies].sort((a, b) => b.y - a.y);
  for (let i = 0; i < byLane.length; i++) {
    for (let j = i + 1; j < byLane.length; j++) {
      const front = byLane[i], back = byLane[j];
      if (front.lane === back.lane && back.y + CAR.h + 1 > front.y) {
        back.y = front.y - CAR.h - 1;
        back.speed = front.speed;
      }
    }
  }
  s.enemies = s.enemies.filter((e) => e.y < 105 && e.y > -40);

  if (collides(s)) s.over = true;
  return s;
}
