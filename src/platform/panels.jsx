import { memo, useEffect, useState } from "react";
import { getLeaderboard } from "../data/gameDb.js";

const optionOf = (o) => (typeof o === "object" ? o : { value: o, label: String(o) });

// Renders a game's settings from its catalog config (boolean / select / range).
export const SettingsPanel = memo(function SettingsPanel({ config, values, onChange, note }) {
  const defs = config.settings ?? [];
  if (!defs.length) return null;
  return (
    <fieldset className="gx-settings">
      <legend>Settings</legend>
      {defs.map((d) => (
        <label key={d.key} className="gx-setting">
          <span>{d.label}</span>
          {d.type === "boolean" && (
            <input type="checkbox" checked={!!values[d.key]} onChange={(e) => onChange(d.key, e.target.checked)} />
          )}
          {d.type === "select" && (
            <select value={values[d.key] ?? d.default} onChange={(e) => onChange(d.key, e.target.value)}>
              {d.options.map(optionOf).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
          {d.type === "range" && (
            <input type="range" min={d.min} max={d.max} step={d.step ?? 1} value={values[d.key] ?? d.default} onChange={(e) => onChange(d.key, Number(e.target.value))} />
          )}
        </label>
      ))}
      {note && <p className="gx-muted">{note}</p>}
    </fieldset>
  );
});

const TOUCH_LABELS = { left: "◀", right: "▶", up: "▲", down: "▼", action: "●", boost: "⚡", brake: "■", extra: "E", extra2: "Q" };

// On-screen buttons for touch devices (hidden via CSS on pointer:fine devices).
export const TouchPad = memo(function TouchPad({ buttons, input, disabled }) {
  if (!buttons.length) return null;
  const handlers = (name) => ({
    onPointerDown: (e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); input.touchDown(name); },
    onPointerUp: () => input.touchUp(name),
    onPointerCancel: () => input.touchUp(name),
    onLostPointerCapture: () => input.touchUp(name),
  });
  return (
    <div className="gx-touch" aria-label="Touch controls">
      {buttons.map((b) => (
        <button key={b} className="gx-touch__btn" data-btn={b} disabled={disabled} aria-label={b} {...handlers(b)}>{TOUCH_LABELS[b] ?? b}</button>
      ))}
    </div>
  );
});

const PERIODS = [["all", "All time"], ["week", "Week"], ["day", "Today"]];

export const LeaderboardPanel = memo(function LeaderboardPanel({ gameId, refreshKey }) {
  const [period, setPeriod] = useState("all");
  const [board, setBoard] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    getLeaderboard(gameId, { period, limit: 10 })
      .then((b) => !cancelled && (setBoard(b), setError("")))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [gameId, period, refreshKey]);
  return (
    <section className="gx-panel" aria-label="Leaderboard">
      <h2>Leaderboard</h2>
      <div className="gx-tabs" role="group" aria-label="Period">
        {PERIODS.map(([id, label]) => (
          <button key={id} className="gx-chip" aria-pressed={period === id} onClick={() => setPeriod(id)}>{label}</button>
        ))}
      </div>
      {error && <p className="gx-error" role="alert">{error}</p>}
      {board && !board.entries.length && <p className="gx-muted">No scores yet. Be the first!</p>}
      {board?.entries.length > 0 && (
        <ol className="gx-board">
          {board.entries.map((e) => (
            <li key={`${e.rank}-${e.name}-${e.score}`} className={e.isYou ? "is-you" : undefined}>
              <span>#{e.rank}</span><span className="gx-board__name">{e.name}{e.isYou ? " (you)" : ""}</span><strong>{e.score.toLocaleString()}</strong>
            </li>
          ))}
        </ol>
      )}
      {board?.you && !board.entries.some((e) => e.isYou) && <p className="gx-muted">Your rank: #{board.you.rank} ({board.you.score.toLocaleString()})</p>}
    </section>
  );
});

export const ResultsModal = memo(function ResultsModal({ result, saveState, best, onRetrySave, onRestart, onExit }) {
  const server = result.server;
  return (
    <div className="gx-overlay" role="dialog" aria-label="Results">
      <h2>{result.completed ? "Mission complete!" : "Run over"}</h2>
      {result.summary && <p className="gx-muted">{result.summary}</p>}
      <p className="gx-big">{result.score.toLocaleString()}</p>
      <p className="gx-muted">
        {server?.isNewBest ? "🎉 New personal best!" : `Best: ${best.toLocaleString()}`}
        {server?.rank ? ` · Rank #${server.rank}` : ""} · {Math.floor(result.activeSeconds / 60)}m {result.activeSeconds % 60}s played
      </p>
      {saveState === "saving" && <p className="gx-muted" role="status">Saving score…</p>}
      {saveState === "error" && (
        <p className="gx-error" role="alert">
          Score could not be saved{result.saveError ? `: ${result.saveError}` : ""}. <button className="gx-link" onClick={onRetrySave}>Retry</button>
        </p>
      )}
      {server?.unlocked?.length > 0 && (
        <ul className="gx-unlocked" aria-label="Achievements unlocked">
          {server.unlocked.map((a) => (
            <li key={a.id}><span aria-hidden="true">{a.icon}</span> <strong>{a.title}</strong> <small>+{a.points} pts</small></li>
          ))}
        </ul>
      )}
      <div className="gx-row">
        <button className="gx-btn gx-btn--primary" onClick={onRestart}>Play again</button>
        <button className="gx-btn" onClick={onExit}>Back to games</button>
      </div>
    </div>
  );
});
