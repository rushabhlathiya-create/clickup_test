// Integration tests for the multi-game platform API (catalog, sessions, history, stats, achievements, prefs).
// Same requirements as api.test.js: a throwaway MySQL database whose name ends in _test, schema applied.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createApp } from "./app.js";
import { closePool, getPool } from "./db.js";

let base, server, dbUp = true, token, other;
const stamp = `${Date.now()}p`;
const emails = [`pa${stamp}@test.dev`, `pb${stamp}@test.dev`];
const GAME = "highway-racing";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const start = async (t = token, body = {}) => (await call("POST", `/api/games/${GAME}/sessions`, { token: t, body })).json.sessionId;

async function call(method, path, { token: t, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(t && { Authorization: `Bearer ${t}` }), ...(body !== undefined && { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: res.status === 204 ? null : await res.json().catch(() => null) };
}
async function signup(email, name) {
  await call("POST", "/api/auth/register", { body: { name, email, password: "password123" } });
  return (await call("POST", "/api/auth/login", { body: { email, password: "password123" } })).json.token;
}

before(async () => {
  if (!/_test$/.test(process.env.DB_NAME || "")) throw new Error("Refusing to run: DB_NAME must end in _test.");
  try {
    await getPool().query("SELECT 1 FROM game_sessions LIMIT 1");
  } catch {
    dbUp = false;
    return;
  }
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  token = await signup(emails[0], "Pat");
  other = await signup(emails[1], "Quinn");
});
after(async () => {
  if (dbUp) await getPool().query("DELETE FROM users WHERE email IN (?)", [emails]);
  server?.close();
  await closePool();
});

describe("platform API", { skip: !dbUp && "MySQL not available" }, () => {
  test("catalog: categories, games and details", async () => {
    const cats = (await call("GET", "/api/games/categories", { token })).json;
    assert.equal(cats.length, 5);
    const games = (await call("GET", "/api/games", { token })).json;
    assert.ok(games.some((g) => g.id === "racing") && games.some((g) => g.id === GAME));
    const g = games.find((x) => x.id === GAME);
    assert.equal(g.category, "racing-driving");
    assert.equal(g.you.gamesPlayed, 0);
    assert.ok(g.config.settings.length > 0);
    assert.equal((await call("GET", `/api/games/${GAME}`, { token })).json.id, GAME);
    assert.equal((await call("GET", "/api/games/unknown-game", { token })).status, 404);
    assert.equal((await call("GET", "/api/games")).status, 401);
  });

  test("every catalog game with a registered module loads valid config", async () => {
    const games = (await call("GET", "/api/games", { token })).json;
    for (const g of games) {
      assert.ok(["easy", "medium", "hard"].includes(g.difficulty), g.id);
      if (g.id !== "racing") assert.ok(g.config.maxScore > 0 && g.config.maxScorePerSecond > 0, `${g.id} needs score caps`);
    }
  });

  test("session lifecycle: start, finish, idempotent retry, stats", async () => {
    const start = await call("POST", `/api/games/${GAME}/sessions`, { token, body: {} });
    assert.equal(start.status, 201);
    const sid = start.json.sessionId;
    assert.equal((await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token, body: { score: -1 } })).status, 400);
    assert.equal((await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token, body: { score: 10, completed: "yes" } })).status, 400);
    // Someone else's session is invisible.
    assert.equal((await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token: other, body: { score: 1 } })).status, 404);
    // Too-short runs are not recorded (stops start/finish loops).
    assert.equal((await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token, body: { score: 10 } })).status, 400);
    await sleep(2100);
    const fin = await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token, body: { score: 10, level: 2, completed: true, activeSeconds: 0 } });
    assert.equal(fin.status, 201);
    assert.equal(fin.json.isNewBest, true);
    assert.equal(fin.json.data.gamesPlayed, 1);
    assert.ok(fin.json.unlocked.some((a) => a.id === `${GAME}-first`));
    assert.ok(fin.json.rank >= 1); // other users in a shared DB may already outrank this run
    const again = await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token, body: { score: 10 } });
    assert.equal(again.status, 200);
    assert.deepEqual(again.json.unlocked, []);
    assert.equal((await call("GET", `/api/games/${GAME}/data`, { token })).json.gamesPlayed, 1);
  });

  test("implausible scores and play time are rejected", async () => {
    const sessionId = await start();
    await sleep(2100);
    const r = await call("POST", `/api/games/${GAME}/sessions/${sessionId}/finish`, { token, body: { score: 150000 } });
    assert.equal(r.status, 400);
    const r2 = await call("POST", `/api/games/${GAME}/sessions/${sessionId}/finish`, { token, body: { score: 5, activeSeconds: 3000 } });
    assert.equal(r2.status, 400);
    // Distance-scored racing keeps its own endpoint; sessions are not for it.
    assert.equal((await call("POST", "/api/games/racing/sessions", { token, body: {} })).status, 400);
    assert.equal((await call("POST", `/api/games/${GAME}/scores`, { token, body: { score: 1 } })).status, 400);
  });

  test("continuing a saved run credits its earlier play time; restart supersedes old sessions", async () => {
    const first = await start();
    // Progress is saved with play time bounded by what the server saw (claim 500s, only a few elapsed).
    assert.equal((await call("PUT", `/api/games/${GAME}/progress`, { token, body: { state: { n: 1 }, playedSeconds: 500 } })).status, 200);
    const d = (await call("GET", `/api/games/${GAME}/data`, { token })).json;
    assert.ok(d.progressSeconds <= 5, "play time claim is clamped");
    // Starting again closes the earlier unfinished session of the same game.
    const second = await start(token, { resume: true });
    assert.equal((await call("POST", `/api/games/${GAME}/sessions/${first}/finish`, { token, body: { score: 1 } })).status, 404);
    await sleep(2100);
    assert.equal((await call("POST", `/api/games/${GAME}/sessions/${second}/finish`, { token, body: { score: 3 } })).status, 201);
    // After the run finished, a late autosave must not bring the progress back.
    const late = await call("PUT", `/api/games/${GAME}/progress`, { token, body: { state: { n: 2 } } });
    assert.equal(late.json.ignored, true);
    assert.equal((await call("GET", `/api/games/${GAME}/progress`, { token })).json.state, null);
  });

  test("finishing a session whose score was deleted answers 409, not 500", async () => {
    const sid = await start();
    await sleep(2100);
    const fin = await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token, body: { score: 2 } });
    await call("DELETE", `/api/games/${GAME}/scores/${fin.json.id}`, { token });
    assert.equal((await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token, body: { score: 2 } })).status, 409);
  });

  test("history, stats, achievements and leaderboard reflect finished runs", async () => {
    const hist = (await call("GET", "/api/users/me/history", { token })).json;
    assert.ok(hist.total >= 1);
    assert.equal(hist.items[0].gameId, GAME);
    assert.ok(hist.items.some((i) => i.completed === true));
    assert.ok(hist.items[0].startedAt <= hist.items[0].endedAt);
    assert.equal((await call("GET", `/api/users/me/history?game=racing`, { token })).json.total, 0);
    const stats = (await call("GET", "/api/users/me/stats", { token })).json;
    assert.ok(stats.totals.gamesPlayed >= 1);
    assert.ok(stats.totals.completions >= 1);
    assert.equal(stats.recentGames[0].gameId, GAME);
    assert.ok(stats.totals.points >= 10);
    const ach = (await call("GET", "/api/achievements", { token })).json;
    assert.ok(ach.items.find((a) => a.id === `${GAME}-first`).unlockedAt);
    assert.equal(ach.items.find((a) => a.id === "platform-explorer").unlockedAt, null);
    assert.ok((await call("GET", `/api/achievements?game=${GAME}`, { token })).json.items.every((a) => a.gameId === GAME || a.gameId === null));
    const lb = (await call("GET", `/api/games/${GAME}/leaderboard`, { token })).json;
    assert.equal(lb.you.score, 10);
    const list = (await call("GET", "/api/games", { token })).json.find((g) => g.id === GAME);
    assert.equal(list.you.highScore, 10);
    assert.ok(list.you.lastPlayedAt > 0);
  });

  test("game settings are validated against the catalog; generic progress", async () => {
    assert.equal((await call("PATCH", `/api/games/${GAME}/prefs`, { token, body: { vehicle: "tank" } })).status, 400);
    assert.equal((await call("PATCH", `/api/games/${GAME}/prefs`, { token, body: { bogus: 1 } })).status, 400);
    assert.equal((await call("PATCH", `/api/games/${GAME}/prefs`, { token, body: {} })).status, 400);
    assert.equal((await call("PATCH", `/api/games/${GAME}/prefs`, { token, body: { vehicle: "muscle" } })).status, 200);
    const d = (await call("GET", `/api/games/${GAME}/data`, { token })).json;
    assert.equal(d.prefs.vehicle, "muscle");
    assert.equal(d.prefs.traffic, "normal");
    await start(); // session games only keep progress while a run is active
    assert.equal((await call("PUT", `/api/games/${GAME}/progress`, { token, body: { state: [1] } })).status, 400);
    assert.equal((await call("PUT", `/api/games/${GAME}/progress`, { token, body: { state: { blob: "x".repeat(30000) } } })).status, 413);
    assert.equal((await call("PUT", `/api/games/${GAME}/progress`, { token, body: { state: { cash: 5 } } })).status, 200);
    assert.deepEqual((await call("GET", `/api/games/${GAME}/progress`, { token })).json.state, { cash: 5 });
  });

  test("racing scores keep working and record play time and achievements", async () => {
    const r = await call("POST", "/api/games/racing/scores", { token, body: { score: 2, level: 1, distance: 10, durationSec: 1 } });
    assert.equal(r.status, 201);
    assert.ok(r.json.unlocked.some((a) => a.id === "racing-first"));
    assert.equal(r.json.data.totalSeconds, 1);
    // Play time can not exceed the time since the previous score / account creation.
    assert.equal((await call("POST", "/api/games/racing/scores", { token, body: { score: 2, distance: 10, durationSec: 3600 } })).status, 400);
    assert.equal((await call("POST", "/api/games/racing/scores", { token, body: { score: 2, distance: 10, durationSec: -3 } })).status, 400);
    const stats = (await call("GET", "/api/users/me/stats", { token })).json;
    assert.ok(stats.totals.distinctGames >= 2);
  });

  test("a session created late can be backdated to the measured run start (bounded)", async () => {
    const bad = await call("POST", `/api/games/${GAME}/sessions`, { token, body: { startedAgoSeconds: 99999 } });
    assert.equal(bad.status, 400);
    const sid = (await call("POST", `/api/games/${GAME}/sessions`, { token, body: { startedAgoSeconds: 30 } })).json.sessionId;
    // 30 s on the clock allows 400 * 30 points; without backdating this would be rejected.
    const fin = await call("POST", `/api/games/${GAME}/sessions/${sid}/finish`, { token, body: { score: 5000, activeSeconds: 25 } });
    assert.equal(fin.status, 201);
  });

  test("account preferences", async () => {
    assert.deepEqual((await call("GET", "/api/users/me/preferences", { token })).json, { sound: true, reducedMotion: false, touchControls: "auto" });
    assert.equal((await call("PATCH", "/api/users/me/preferences", { token, body: { touchControls: "weird" } })).status, 400);
    assert.equal((await call("PATCH", "/api/users/me/preferences", { token, body: { evil: true } })).status, 400);
    const r = await call("PATCH", "/api/users/me/preferences", { token, body: { reducedMotion: true } });
    assert.equal(r.json.reducedMotion, true);
    assert.equal((await call("GET", "/api/users/me/preferences", { token })).json.reducedMotion, true);
  });
});
