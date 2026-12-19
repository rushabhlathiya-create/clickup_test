// Integration tests against a real MySQL database (run `npm run db:setup` first;
// set DB_* env vars, ideally pointing at a throwaway DB such as DB_NAME=racing_test).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createApp } from "./app.js";
import { closePool, getPool } from "./db.js";

let base, server, dbUp = true;
const stamp = Date.now();
const emails = [`a${stamp}@test.dev`, `b${stamp}@test.dev`];

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body !== undefined && { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: res.status === 204 ? null : await res.json().catch(() => null) };
}
async function signup(email, name) {
  assert.equal((await call("POST", "/api/auth/register", { body: { name, email, password: "password123" } })).status, 201);
  const r = await call("POST", "/api/auth/login", { body: { email, password: "password123" } });
  assert.equal(r.status, 200);
  return r.json.token;
}

before(async () => {
  if (!/_test$/.test(process.env.DB_NAME || "")) {
    throw new Error("Refusing to run: set DB_NAME to a throwaway database ending in _test.");
  }
  try {
    await getPool().query("SELECT 1 FROM users LIMIT 1");
  } catch {
    dbUp = false;
    return;
  }
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (dbUp) await getPool().query("DELETE FROM users WHERE email IN (?)", [emails]);
  server?.close();
  await closePool();
});

describe("API", { skip: !dbUp && "MySQL not available" }, () => {
  let ta, tb;

  test("auth validation and flow", async (t) => {
    if (!dbUp) return t.skip();
    assert.equal((await call("POST", "/api/auth/register", { body: { name: "", email: "x", password: "1" } })).status, 400);
    ta = await signup(emails[0], "Alice");
    tb = await signup(emails[1], "Bob");
    assert.equal((await call("POST", "/api/auth/register", { body: { name: "A", email: emails[0], password: "password123" } })).status, 409);
    assert.equal((await call("POST", "/api/auth/login", { body: { email: emails[0], password: "wrong" } })).status, 401);
    assert.equal((await call("GET", "/api/auth/me")).status, 401);
    assert.equal((await call("GET", "/api/auth/me", { token: ta })).json.email, emails[0]);
  });

  test("profile update", async (t) => {
    if (!dbUp) return t.skip();
    const r = await call("PATCH", "/api/users/me", { token: ta, body: { name: "Alice2" } });
    assert.equal(r.json.name, "Alice2");
    assert.equal((await call("PATCH", "/api/users/me", { token: ta, body: {} })).status, 400);
    assert.equal((await call("PATCH", "/api/users/me", { token: ta, body: { newPassword: "newpassword1", currentPassword: "bad" } })).status, 403);
    assert.equal((await call("PATCH", "/api/users/me", { token: ta, body: { email: emails[1] } })).status, 409);
  });

  test("scores, stats and validation", async (t) => {
    if (!dbUp) return t.skip();
    assert.equal((await call("GET", "/api/games/nope/data", { token: ta })).status, 404);
    assert.equal((await call("POST", "/api/games/racing/scores", { token: ta, body: { score: -1 } })).status, 400);
    assert.equal((await call("POST", "/api/games/racing/scores", { token: ta, body: { score: "9" } })).status, 400);
    assert.equal((await call("POST", "/api/games/racing/scores", { token: ta, body: { score: 9999, distance: 10 } })).status, 400);
    // Distance beyond what top speed allows since the last submission is rejected.
    assert.equal((await call("POST", "/api/games/racing/scores", { token: ta, body: { score: 1000, distance: 5000 } })).status, 400);
    const r1 = await call("POST", "/api/games/racing/scores", { token: ta, body: { score: 20, level: 2, distance: 100 } });
    assert.equal(r1.status, 201);
    assert.equal(r1.json.isNewBest, true);
    const r2 = await call("POST", "/api/games/racing/scores", { token: ta, body: { score: 8, level: 1, distance: 40 } });
    assert.equal(r2.json.isNewBest, false);
    const d = (await call("GET", "/api/games/racing/data", { token: ta })).json;
    assert.equal(d.highScore, 20);
    assert.equal(d.gamesPlayed, 2);
    assert.equal(d.totalDistance, 140);
    assert.equal(d.lastRun.score, 8);
    const list = (await call("GET", "/api/games/racing/scores", { token: ta })).json;
    assert.equal(list.total, 2);
    // Delete the best score: aggregates recompute.
    const del = await call("DELETE", `/api/games/racing/scores/${r1.json.id}`, { token: ta });
    assert.equal(del.json.highScore, 8);
    assert.equal(del.json.gamesPlayed, 1);
    assert.equal((await call("DELETE", `/api/games/racing/scores/${r1.json.id}`, { token: ta })).status, 404);
    // Cannot delete someone else's score.
    const mine = list.items.find((s) => s.score === 8);
    assert.equal((await call("DELETE", `/api/games/racing/scores/${mine.id}`, { token: tb })).status, 404);
  });

  test("score submission is idempotent per runId", async (t) => {
    if (!dbUp) return t.skip();
    const body = { score: 2, level: 1, distance: 10, runId: "a".repeat(32) };
    const before = (await call("GET", "/api/games/racing/data", { token: ta })).json.gamesPlayed;
    assert.equal((await call("POST", "/api/games/racing/scores", { token: ta, body })).status, 201);
    assert.equal((await call("POST", "/api/games/racing/scores", { token: ta, body })).status, 201);
    assert.equal((await call("GET", "/api/games/racing/data", { token: ta })).json.gamesPlayed, before + 1);
    assert.equal((await call("POST", "/api/games/racing/scores", { token: ta, body: { ...body, runId: "bad" } })).status, 400);
    // A delayed retry (finished long ago) keeps newer saved progress and doesn't become the last run.
    const st = { playerX: 1, speed: 50, distance: 10, scroll: 3, enemies: [] };
    await call("POST", "/api/games/racing/scores", { token: ta, body: { score: 3, distance: 15, runId: "c".repeat(32) } });
    await call("PUT", "/api/games/racing/progress", { token: ta, body: { state: st } });
    await call("POST", "/api/games/racing/scores", { token: ta, body: { score: 1, distance: 5, runId: "b".repeat(32), ageMs: 600000 } });
    assert.deepEqual((await call("GET", "/api/games/racing/progress", { token: ta })).json.state, st);
    assert.equal((await call("GET", "/api/games/racing/data", { token: ta })).json.lastRun.score, 3);
    // A run that just finished clears progress saved before it.
    await call("POST", "/api/games/racing/scores", { token: ta, body: { score: 1, distance: 5 } });
    assert.equal((await call("GET", "/api/games/racing/progress", { token: ta })).json.state, null);
    await call("DELETE", "/api/games/racing/progress", { token: ta });
  });

  test("leaderboard ranks users", async (t) => {
    if (!dbUp) return t.skip();
    await call("POST", "/api/games/racing/scores", { token: tb, body: { score: 20, level: 5, distance: 100 } });
    const lb = (await call("GET", "/api/games/racing/leaderboard?limit=100", { token: ta })).json;
    const names = lb.entries.map((e) => e.name);
    assert.ok(names.indexOf("Bob") < names.indexOf("Alice2"));
    assert.equal(lb.you.score, 8);
    assert.ok(lb.you.rank >= 2);
    assert.equal(lb.entries.find((e) => e.name === "Bob").isYou, false);
    const wk = (await call("GET", "/api/games/racing/leaderboard?period=week", { token: ta })).json;
    assert.equal(wk.you.score, 8);
    assert.equal((await call("GET", "/api/games/racing/leaderboard?period=bogus", { token: ta })).status, 400);
    assert.equal((await call("GET", "/api/games/racing/leaderboard")).status, 401);
  });

  test("progress save / load / clear and prefs", async (t) => {
    if (!dbUp) return t.skip();
    const state = { playerX: 1, speed: 50, distance: 10, scroll: 3, enemies: [{ lane: 1, y: 5, speed: 40, color: "red" }] };
    assert.equal((await call("PUT", "/api/games/racing/progress", { token: ta, body: { state: { bad: 1 } } })).status, 400);
    assert.equal((await call("PUT", "/api/games/racing/progress", { token: ta, body: { state } })).status, 200);
    assert.deepEqual((await call("GET", "/api/games/racing/progress", { token: ta })).json.state, state);
    assert.deepEqual((await call("GET", "/api/games/racing/data", { token: ta })).json.progress, state);
    assert.equal((await call("GET", "/api/games/racing/progress", { token: tb })).json.state, null);
    // Finishing a run clears saved progress.
    await call("POST", "/api/games/racing/scores", { token: ta, body: { score: 5, level: 1, distance: 25 } });
    assert.equal((await call("GET", "/api/games/racing/progress", { token: ta })).json.state, null);
    await call("PUT", "/api/games/racing/progress", { token: ta, body: { state } });
    assert.equal((await call("DELETE", "/api/games/racing/progress", { token: ta })).status, 204);

    assert.equal((await call("PATCH", "/api/games/racing/prefs", { token: ta, body: { sound: "no" } })).status, 400);
    await call("PATCH", "/api/games/racing/prefs", { token: ta, body: { sound: false } });
    assert.equal((await call("GET", "/api/games/racing/data", { token: ta })).json.prefs.sound, false);
  });

  test("SQL injection attempts are inert; logout revokes token", async (t) => {
    if (!dbUp) return t.skip();
    const r = await call("POST", "/api/auth/login", { body: { email: "' OR 1=1 --", password: "x" } });
    assert.equal(r.status, 401);
    assert.equal((await call("POST", "/api/auth/logout", { token: tb })).status, 200);
    assert.equal((await call("GET", "/api/auth/me", { token: tb })).status, 401);
  });
});
