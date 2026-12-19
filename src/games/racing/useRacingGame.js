import { useCallback, useEffect, useRef, useState } from "react";
import { getRacingData, updateRacingData } from "../../data/gameDb.js";
import { createState, restoreState, snapshot, step } from "./engine.js";
import * as sound from "./sound.js";

const KEY_MAP = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
const HUD_EVERY_MS = 100;
const SAVE_EVERY_MS = 2000;

const hudOf = (s) => ({ score: s.score, speed: Math.round(s.speed), level: s.level });

export default function useRacingGame(email) {
  const [data, setData] = useState(() => getRacingData(email));
  const [status, setStatus] = useState("idle"); // idle | running | paused | over
  const [hud, setHud] = useState({ score: 0, speed: 0, level: 1 });
  const [result, setResult] = useState(null);

  const rendererRef = useRef(null);
  const stateRef = useRef(createState());
  const statusRef = useRef(status);
  const inputRef = useRef({ left: false, right: false, up: false, down: false });
  statusRef.current = status;

  const patch = useCallback((p) => setData(updateRacingData(email, p)), [email]);

  const saveProgress = useCallback(() => {
    const s = stateRef.current;
    if (!s.over && s.distance > 0) updateRacingData(email, { progress: snapshot(s) });
  }, [email]);

  const setKey = useCallback((name, down) => {
    const inp = inputRef.current;
    if (down && name === "up" && !inp.up && statusRef.current === "running") sound.play("boost");
    inp[name] = down;
  }, []);

  const begin = useCallback((s, nextStatus) => {
    stateRef.current = s;
    inputRef.current = { left: false, right: false, up: false, down: false };
    rendererRef.current?.render(s);
    setHud(hudOf(s));
    setResult(null);
    setStatus(nextStatus);
  }, []);

  const start = useCallback(() => {
    sound.unlock();
    sound.play("start");
    patch({ progress: null });
    begin(createState(), "running");
  }, [begin, patch]);

  const continueSaved = useCallback(() => {
    sound.unlock();
    const s = restoreState(getRacingData(email).progress);
    if (!s) return start();
    begin(s, "paused");
  }, [begin, email, start]);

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
    patch((d) => ({ prefs: { ...d.prefs, sound: !d.prefs.sound } }));
  }, [patch]);

  useEffect(() => {
    sound.setEnabled(data.prefs.sound);
    if (data.prefs.sound && statusRef.current === "running") sound.startEngine();
  }, [data.prefs.sound]);

  const finish = useCallback(() => {
    const s = stateRef.current;
    sound.play("crash");
    const prev = getRacingData(email);
    const isNewBest = s.score > prev.highScore;
    const next = updateRacingData(email, {
      highScore: Math.max(prev.highScore, s.score),
      gamesPlayed: prev.gamesPlayed + 1,
      totalDistance: prev.totalDistance + s.distance,
      lastRun: { score: s.score, level: s.level, distance: Math.round(s.distance), at: Date.now() },
      progress: null,
    });
    setData(next);
    setHud(hudOf(s));
    setResult({ score: s.score, best: next.highScore, isNewBest, level: s.level });
    setStatus("over");
  }, [email]);

  // Game loop: only active while running.
  useEffect(() => {
    if (status !== "running") return;
    sound.startEngine();
    let raf, last = performance.now(), lastHud = 0, lastSave = 0;
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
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
      if (statusRef.current === "running" || statusRef.current === "paused") saveProgress();
      sound.stopEngine();
    },
    [saveProgress]
  );

  return { rendererRef, status, hud, data, result, start, continueSaved, pause, resume, togglePause, toggleSound, setKey };
}
