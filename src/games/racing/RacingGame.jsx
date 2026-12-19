import Leaderboard from "./Leaderboard.jsx";
import Stage from "./Stage.jsx";
import TouchControls from "./TouchControls.jsx";
import { GameOverModal, PauseOverlay, StartOverlay } from "./Overlays.jsx";
import useRacingGame from "./useRacingGame.js";
import "./racing.css";

export default function RacingGame({ onExit }) {
  const g = useRacingGame();
  const { status, hud, data } = g;
  const active = status === "running" || status === "paused";

  return (
    <div className="racing">
      <header className="racing__bar">
        <button className="rg-btn rg-btn--ghost" onClick={onExit}>← Games</button>
        <h1>Turbo Racer</h1>
        <button
          className="rg-btn rg-btn--ghost"
          onClick={g.toggleSound}
          aria-pressed={data.prefs.sound}
          aria-label={data.prefs.sound ? "Mute sound" : "Unmute sound"}
        >
          {data.prefs.sound ? "🔊" : "🔇"}
        </button>
      </header>

      <div className="racing__main">
        <Stage rendererRef={g.rendererRef}>
          <div className="hud" aria-live="off">
            <div className="hud__item"><span>Score</span><strong>{hud.score}</strong></div>
            <div className="hud__item"><span>Best</span><strong>{Math.max(data.highScore, hud.score)}</strong></div>
            <div className="hud__item"><span>Level</span><strong>{hud.level}</strong></div>
          </div>
          <div className="speedo">
            <strong>{hud.speed}</strong><span>km/h</span>
            <i className="speedo__bar"><b style={{ width: `${Math.min(hud.speed / 240, 1) * 100}%` }} /></i>
          </div>
          {status === "idle" && (
            <StartOverlay
              highScore={data.highScore}
              hasSaved={!!data.progress}
              onStart={g.start}
              onContinue={g.continueSaved}
            />
          )}
          {status === "paused" && <PauseOverlay onResume={g.resume} onRestart={g.start} />}
          {status === "over" && g.result && (
            <GameOverModal result={g.result} onRestart={g.start} onMenu={onExit} />
          )}
        </Stage>

        <aside className="racing__side">
          <div className="actions">
            <button className="rg-btn" disabled={!active} onClick={g.togglePause}>
              {status === "paused" ? "Resume" : "Pause"}
            </button>
            <button className="rg-btn" disabled={status === "idle"} onClick={g.start}>Restart</button>
          </div>
          <ul className="stats">
            <li><span>Highest score</span><strong>{data.highScore}</strong></li>
            <li><span>Races played</span><strong>{data.gamesPlayed}</strong></li>
            <li><span>Total distance</span><strong>{(data.totalDistance / 1000).toFixed(1)} km</strong></li>
            {data.lastRun && <li><span>Last score</span><strong>{data.lastRun.score}</strong></li>}
          </ul>
          {g.loadError && <p className="error" role="alert">Could not load saved data: {g.loadError}</p>}
          <Leaderboard game="racing" refreshKey={g.scoresVersion} />
          <p className="keys">← → steer · ↑ speed up · ↓ slow down · P / Esc pause</p>
        </aside>
      </div>

      <TouchControls setKey={g.setKey} />
    </div>
  );
}
