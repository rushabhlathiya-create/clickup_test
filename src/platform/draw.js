// Shared canvas helpers + 2D math used across games (kept dependency-free and pure where possible).
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Axis-aligned overlap test for {x,y,w,h} rectangles (x,y = top-left).
export const rectsOverlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// Oriented rectangle (centre cx,cy; size w,h; rotation angle) corner points.
export function rectCorners(cx, cy, w, h, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => ({ x: cx + x * c - y * s, y: cy + x * s + y * c }));
}

// Separating-axis test for two convex polygons given as arrays of {x,y}.
export function polygonsOverlap(a, b) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
      const ax = p2.y - p1.y, ay = p1.x - p2.x;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const p of a) { const d = p.x * ax + p.y * ay; minA = Math.min(minA, d); maxA = Math.max(maxA, d); }
      for (const p of b) { const d = p.x * ax + p.y * ay; minB = Math.min(minB, d); maxB = Math.max(maxB, d); }
      if (maxA < minB || maxB < minA) return false;
    }
  }
  return true;
}

export function roundRect(ctx, x, y, w, h, r = 6) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

export function text(ctx, str, x, y, { size = 16, color = "#fff", align = "left", weight = "600" } = {}) {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.fillText(str, x, y);
}

// Simple particle pool: spawn({x,y,vx,vy,life,size,color}); update(dt); draw(ctx).
export function createParticles(max = 300) {
  const list = [];
  return {
    list,
    spawn(p) {
      if (list.length >= max) list.shift();
      list.push({ ...p, age: 0 });
    },
    burst(x, y, count, { speed = 120, life = 0.6, size = 3, color = "#fb923c", gravity = 0 } = {}, rand = Math.random) {
      for (let i = 0; i < count; i++) {
        const a = rand() * Math.PI * 2, v = speed * (0.3 + rand() * 0.7);
        this.spawn({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: life * (0.6 + rand() * 0.6), size: size * (0.6 + rand() * 0.8), color, gravity });
      }
    },
    update(dt) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.age += dt;
        if (p.age >= p.life) { list.splice(i, 1); continue; }
        p.vy += (p.gravity || 0) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    },
    draw(ctx) {
      for (const p of list) {
        ctx.globalAlpha = 1 - p.age / p.life;
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalAlpha = 1;
    },
  };
}
