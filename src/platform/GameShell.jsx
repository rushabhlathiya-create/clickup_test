import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clearProgress } from "../data/gameDb.js";
import CanvasRunner from "./CanvasRunner.jsx";
import { createInput } from "./input.js";
import { LeaderboardPanel, ResultsModal, SettingsPanel, TouchPad } from "./panels.jsx";
import useGameSession from "./useGameSession.js";
import "./shell.css";

const EMPTY_HUD = { score: 0, level: null, items: [] };
const formatItem = (v) => (typeof v === "number" ? v.toLocaleString() : v);

// Common frame for every non-custom game: top bar, stage, overlays (start/pause/results), side panel.
export default function GameShell({ game, entry, onExit }) {
  const { config } = game;
  const s = useGameSession(game.id, config);
  const inputRef = useRef(null);
  inputRef.current ??= createInput();
  const [mod, setMod] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [hud, setHud] = useState(EMPTY_HUD);
  // Start every run with a clean HUD (UI games only publish a score once it changes).
  const [hudRun, setHudRun] = useState(s.run.key);
  if (hudRun !== s.run.key) {
    setHudRun(s.run.key);
    setHud(EMPTY_HUD);
  }
  const [scoreVersion, setScoreVersion] = useState(0);
  const rootRef = useRef(null);

  // Load the game module once (code-split per game).
  useEffect(() => {
    let cancelled = false;
    entry.load().then((m) => !cancelled && setMod(m.default)).catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, [entry]);

  const Ui = useMemo(() => (entry.kind === "ui" && mod ? mod : null), [entry.kind, mod]);
  const running = s.status === "running";
  const active = running || s.status === "paused";

  // Keyboard: game controls while running; P / Esc toggles pause.
  useEffect(() => {
    const input = inputRef.current;
    const onKey = (e) => {
      if (e.target.closest?.("input, select, textarea")) return;
      if (e.key === "Escape" || e.key === "p" || e.key === "P") {
        if (s.status === "running") s.pause();
        else if (s.status === "paused") s.resume();
        return;
      }
      // Only canvas games use the shared key mapping; UI games keep native keyboard behaviour (buttons, inputs).
      if (s.status === "running" && entry.kind === "canvas" && input.keyDown(e)) e.preventDefault();
    };
    const onUp = (e) => input.keyUp(e);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", input.reset); // keyup events are lost when the window loses focus
    return () => {
      window.removeEventListener("blur", input.reset);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
      input.reset();
    };
  }, [s.status, s.pause, s.resume, entry.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!running) inputRef.current.reset();
  }, [running]);

  useEffect(() => {
    if (s.saveState === "saved") setScoreVersion((v) => v + 1);
  }, [s.saveState]);

  const onBadSave = useCallback(() => clearProgress(game.id).catch(() => {}), [game.id]);
  const onHud = useCallback((h) => setHud(h), []);
  const onScore = useCallback((score) => setHud((h) => (h.score === score ? h : { ...h, score })), []);
  const snapshotRef = s.snapshotRef;
  const onSnapshot = useCallback((fn) => { snapshotRef.current = fn; }, [snapshotRef]);
  const best = Math.max(s.data?.highScore ?? 0, hud.score);

  return (
    <div className="gx-shell" ref={rootRef}>
      <header className="gx-bar">
        <button className="gx-btn gx-btn--ghost" onClick={() => s.exit(onExit)}>← Games</button>
        <h1>{game.title}</h1>
        <div className="gx-bar__actions">
          <button className="gx-btn gx-btn--ghost" disabled={!active} onClick={running ? s.pause : s.resume}>{s.status === "paused" ? "Resume" : "Pause"}</button>
          <button className="gx-btn gx-btn--ghost" disabled={s.status === "idle" || s.status === "loading"} onClick={s.restart}>Restart</button>
        </div>
      </header>

      <div className="gx-main">
        <div className="gx-stage" data-status={s.status} data-kind={entry.kind}>
          <div className="gx-hud" aria-live="off">
            <div><span>Score</span><strong>{hud.score.toLocaleString()}</strong></div>
            <div><span>Best</span><strong>{best.toLocaleString()}</strong></div>
            {hud.level != null && <div><span>Level</span><strong>{hud.level}</strong></div>}
            {hud.items.map((it) => (
              <div key={it.label}><span>{it.label}</span><strong>{formatItem(it.value)}</strong></div>
            ))}
          </div>

          {mod && s.status !== "loading" && s.status !== "idle" && entry.kind === "canvas" && (
            <CanvasRunner
              key={s.run.key}
              module={mod}
              settings={s.settings}
              saved={s.run.saved}
              paused={s.status === "paused"}
              inputRef={inputRef}
              snapshotRef={s.snapshotRef}
              onHud={onHud}
              onFinish={s.finish}
              onBadSave={onBadSave}
            />
          )}
          {Ui && s.status !== "loading" && s.status !== "idle" && (
            <div className="gx-ui">
              <Ui
                key={s.run.key}
                settings={s.settings}
                saved={s.run.saved}
                paused={s.status === "paused"}
                onScore={onScore}
                onSnapshot={onSnapshot}
                onFinish={s.finish}
              />
            </div>
          )}
          {entry.kind === "canvas" && (s.status === "loading" || s.status === "idle") && <div className="gx-canvas gx-canvas--blank" />}

          {s.status === "loading" && <p className="gx-overlay" role="status">Loading…</p>}
          {loadFailed && <p className="gx-overlay gx-error" role="alert">Could not load this game. Check your connection and try again.</p>}
          {s.status === "idle" && mod && (
            <div className="gx-overlay">
              <h2>{game.title}</h2>
              <p className="gx-muted">{game.description}</p>
              {s.loadError && <p className="gx-error" role="alert">Saved data unavailable: {s.loadError}</p>}
              <div className="gx-row">
                <button className="gx-btn gx-btn--primary" onClick={s.start}>Play</button>
                {s.data?.progress && <button className="gx-btn" onClick={s.continueSaved}>Continue saved game</button>}
              </div>
              <SettingsPanel config={config} values={s.settings} onChange={s.updateSetting} />
            </div>
          )}
          {s.status === "paused" && (
            <div className="gx-overlay" role="dialog" aria-label="Paused">
              <h2>Paused</h2>
              <p className="gx-muted">Your progress is saved automatically.</p>
              <div className="gx-row">
                <button className="gx-btn gx-btn--primary" onClick={s.resume}>Resume</button>
                <button className="gx-btn" onClick={s.restart}>Restart</button>
                <button className="gx-btn" onClick={() => s.exit(onExit)}>Exit</button>
              </div>
              <SettingsPanel config={config} values={s.settings} onChange={s.updateSetting} note="Changes apply from the next run." />
            </div>
          )}
          {s.status === "over" && s.result && (
            <ResultsModal result={s.result} saveState={s.saveState} best={s.data?.highScore ?? 0} onRetrySave={s.retrySave} onRestart={s.start} onExit={() => s.exit(onExit)} />
          )}
        </div>

        <aside className="gx-side">
          <ul className="gx-stats">
            <li><span>Highest score</span><strong>{(s.data?.highScore ?? 0).toLocaleString()}</strong></li>
            <li><span>Games played</span><strong>{s.data?.gamesPlayed ?? 0}</strong></li>
            <li><span>Time played</span><strong>{Math.round((s.data?.totalSeconds ?? 0) / 60)} min</strong></li>
          </ul>
          <section aria-label="Controls" className="gx-panel">
            <h2>Controls</h2>
            <dl className="gx-controls">
              {(config.controls ?? []).map((c) => (
                <div key={c.keys}><dt>{c.keys}</dt><dd>{c.action}</dd></div>
              ))}
              <div><dt>P / Esc</dt><dd>Pause / resume</dd></div>
            </dl>
          </section>
          <LeaderboardPanel gameId={game.id} refreshKey={scoreVersion} />
        </aside>
      </div>

      {entry.kind === "canvas" && <TouchPad buttons={config.touch ?? []} input={inputRef.current} disabled={!running} />}
    </div>
  );
}
