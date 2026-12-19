import { useCallback, useEffect, useRef, useState } from "react";
import { clearProgress, defaultRacingData, getGameData, saveProgress as pushProgress, savePrefs, submitScore } from "../../data/gameDb.js";
import { createState, restoreState, snapshot, step } from "./engine.js";
import * as sound from "./sound.js";

const KEY_MAP = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
const HUD_EVERY_MS = 100;
const SAVE_EVERY_MS = 2000;
const GAME = "racing";
const SCORE_RETRY_MS = [2000, 5000, 15000];
const quiet = () => {}; // background syncs must never break gameplay

const hudOf = (s) => ({ score: s.score, speed: Math.round(s.speed), level: s.level });

export default function useRacingGame() {
  const [data, setData] = useState(defaultRacingData);
  const [loadError, setLoadError] = useState("");
  const [scoresVersion, setScoresVersion] = useState(0); // bumps after a score is saved (refreshes leaderboard)
  const [status, setStatus] = useState("idle"); // idle | running | paused | over
  const [hud, setHud] = useState({ score: 0, speed: 0, level: 1 });
  const [result, setResult] = useState(null);

  const rendererRef = useRef(null);
  const progressRef = useRef({ queued: false, snap: null, keepalive: false }); // coalesces progress saves
  const syncRef = useRef(Promise.resolve()); // serializes server writes so they land in order
  const stateRef = useRef(createState());
  const playMsRef = useRef(0); // active play time of the current run, reported with the score
  const statusRef = useRef(status);
  const inputRef = useRef({ left: false, right: false, up: false, down: false });
  statusRef.current = status;

  // Load stats, saved progress and prefs from the API.
  useEffect(() => {
    let cancelled = false;
    getGameData(GAME)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setLoadError(e.message));
    return () => {
      cancelled = true;
    };
  }, []);

  // Run server writes one after another: a stale progress PUT can't land after a score/clear.
  const enqueue = useCallback((fn) => {
    const p = syncRef.current.then(fn);
    syncRef.current = p.catch(quiet);
    return p;
  }, []);

  const saveProgress = useCallback((keepalive = false) => {
    const s = stateRef.current;
    if (s.over || s.distance <= 0) return;
    // Only the latest snapshot matters: if a save is already queued, just update it.
    const pr = progressRef.current;
    pr.snap = snapshot(s);
    pr.keepalive ||= keepalive;
    if (pr.queued) return;
    pr.queued = true;
    enqueue(() => {
      const { snap, keepalive: ka } = pr;
      pr.queued = false;
      pr.keepalive = false;
      return pushProgress(GAME, snap, { keepalive: ka });
    }).catch(quiet);
  }, [enqueue]);

  const setKey = useCallback((name, down) => {
    const inp = inputRef.current;
    if (down && name === "up" && !inp.up && statusRef.current === "running") sound.play("boost");
    inp[name] = down;
  }, []);

  const begin = useCallback((s, nextStatus) => {
    stateRef.current = s;
    playMsRef.current = 0;
    inputRef.current = { left: false, right: false, up: false, down: false };
    rendererRef.current?.render(s);
    setHud(hudOf(s));
    setResult(null);
    setStatus(nextStatus);
  }, []);

  const start = useCallback(() => {
    sound.unlock();
    sound.play("start");
    enqueue(() => clearProgress(GAME)).catch(quiet);
    setData((d) => ({ ...d, progress: null }));
    begin(createState(), "running");
  }, [begin, enqueue]);

  const continueSaved = useCallback(() => {
    sound.unlock();
    const s = restoreState(data.progress);
    if (!s) return start();
    begin(s, "paused");
  }, [begin, data.progress, start]);

  const pause = useCallback(() => {
    if (statusRef.current !== "running") return;
    sound.play("pause");
    saveProgress();
    setStatus("paused");
  }, [saveProgress]);

  const resume = useCallback(() => {
    if (statusRef.current !== "paused") return;
    sound.unlock();
    sound.play("resume");
    inputRef.current = { left: false, right: false, up: false, down: false };
    setStatus("running");
  }, []);

  const togglePause = useCallback(() => (statusRef.current === "running" ? pause() : resume()), [pause, resume]);

  const toggleSound = useCallback(() => {
    sound.unlock();
    const sound_ = !data.prefs.sound;
    setData((d) => ({ ...d, prefs: { ...d.prefs, sound: sound_ } }));
    savePrefs(GAME, { sound: sound_ }).catch(quiet);
  }, [data.prefs.sound]);

  useEffect(() => {
    sound.setEnabled(data.prefs.sound);
    if (data.prefs.sound && statusRef.current === "running") sound.startEngine();
  }, [data.prefs.sound]);

  const finish = useCallback(() => {
    const s = stateRef.current;
    sound.play("crash");
    const run = { score: s.score, level: s.level, distance: Math.round(s.distance) };
    const isNewBest = s.score > data.highScore;
    // Show the result immediately from local state, then reconcile with the server's totals.
    setData((d) => ({
      ...d,
      highScore: Math.max(d.highScore, run.score),
      gamesPlayed: d.gamesPlayed + 1,
      totalDistance: d.totalDistance + run.distance,
      lastRun: { ...run, at: Date.now() },
      progress: null,
    }));
    setHud(hudOf(s));
    setResult({ ...run, best: Math.max(data.highScore, run.score), isNewBest, saveFailed: false });
    setStatus("over");
    // Retry with backoff; the run id makes repeats safe if an earlier attempt actually landed.
    const durationSec = Math.round(playMsRef.current / 1000);
    const finishedAt = Date.now();
    const runId = crypto.randomUUID().replaceAll("-", "");
    const attempt = (n) =>
      enqueue(() => submitScore(GAME, { ...run, durationSec, runId, ageMs: Date.now() - finishedAt }))
        .then((r) => {
          setData((d) => ({ ...d, ...r.data, prefs: d.prefs }));
          setResult((cur) => cur && { ...cur, best: Math.max(cur.best, r.highScore), isNewBest: cur.isNewBest || r.isNewBest, saveFailed: false });
          setScoresVersion((v) => v + 1);
        })
        .catch((e) => {
          if (n < SCORE_RETRY_MS.length && (e.status === 0 || e.status >= 500 || e.name === "TimeoutError")) {
            setTimeout(() => attempt(n + 1), SCORE_RETRY_MS[n]);
          } else {
            setResult((cur) => cur && { ...cur, saveFailed: true });
          }
        });
    attempt(0);
  }, [data.highScore, enqueue]);

  // Game loop: only active while running.
  useEffect(() => {
    if (status !== "running") return;
    sound.startEngine();
    let raf, last = performance.now(), lastHud = 0, lastSave = 0;
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      playMsRef.current += dt * 1000;
      const s = step(stateRef.current, dt, inputRef.current);
      rendererRef.current?.render(s);
      sound.setEngineSpeed(s.speed);
      if (s.over) return finish();
      if (now - lastHud >= HUD_EVERY_MS) {
        lastHud = now;
        setHud((h) => {
          const n = hudOf(s);
          return h.score === n.score && h.speed === n.speed && h.level === n.level ? h : n;
        });
      }
      if (now - lastSave >= SAVE_EVERY_MS) {
        lastSave = now;
        saveProgress();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      sound.stopEngine();
    };
  }, [status, finish, saveProgress]);

  // Keyboard + auto-pause when the tab loses focus.
  useEffect(() => {
    const onDown = (e) => {
      if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const dir = KEY_MAP[e.key];
      if (dir) {
        e.preventDefault();
        setKey(dir, true);
      } else if (e.key === "p" || e.key === "P" || e.key === "Escape") {
        if (statusRef.current === "running" || statusRef.current === "paused") togglePause();
      }
    };
    const onUp = (e) => KEY_MAP[e.key] && setKey(KEY_MAP[e.key], false);
    const onHide = () => document.hidden && pause();
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", pause);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", pause);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [setKey, togglePause, pause]);

  // Save progress when leaving the game mid-run.
  useEffect(
    () => () => {
      if (statusRef.current === "running" || statusRef.current === "paused") saveProgress(true);
      sound.stopEngine();
    },
    [saveProgress]
  );

  return { rendererRef, status, hud, data, result, loadError, scoresVersion, start, continueSaved, pause, resume, togglePause, toggleSound, setKey };
}
