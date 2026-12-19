import { useEffect, useRef } from "react";

function useAutoFocus(delay = 0) {
  const ref = useRef(null);
  useEffect(() => {
    const id = setTimeout(() => ref.current?.focus(), delay);
    return () => clearTimeout(id);
  }, [delay]);
  return ref;
}

export function StartOverlay({ highScore, hasSaved, onStart, onContinue }) {
  const ref = useAutoFocus();
  return (
    <div className="overlay" role="dialog" aria-label="Start game">
      <h2 className="overlay__title">Turbo Racer</h2>
      <p className="overlay__sub">Dodge traffic. Go the distance.</p>
      <p className="overlay__best">Best score <strong>{highScore}</strong></p>
      <button ref={ref} className="rg-btn rg-btn--primary" onClick={onStart}>Start Game</button>
      {hasSaved && (
        <button className="rg-btn" onClick={onContinue}>Continue saved race</button>
      )}
      <p className="overlay__hint">← → steer · ↑ faster · ↓ slower · P pause</p>
    </div>
  );
}

export function PauseOverlay({ onResume, onRestart }) {
  const ref = useAutoFocus();
  return (
    <div className="overlay" role="dialog" aria-label="Paused">
      <h2 className="overlay__title">Paused</h2>
      <button ref={ref} className="rg-btn rg-btn--primary" onClick={onResume}>Resume</button>
      <button className="rg-btn" onClick={onRestart}>Restart</button>
    </div>
  );
}

export function GameOverModal({ result, onRestart, onMenu }) {
  // Delay focus so a key still held at the moment of the crash can't instantly restart.
  const ref = useAutoFocus(500);
  return (
    <div className="overlay overlay--over" role="dialog" aria-modal="true" aria-label="Game over">
      <h2 className="overlay__title overlay__title--crash">Game Over</h2>
      {result.isNewBest && <p className="badge">New high score!</p>}
      <dl className="results">
        <div><dt>Final score</dt><dd>{result.score}</dd></div>
        <div><dt>Highest score</dt><dd>{result.best}</dd></div>
        <div><dt>Level reached</dt><dd>{result.level}</dd></div>
      </dl>
      {result.saveFailed && <p className="error" role="alert">Could not save your score. Check your connection.</p>}
      <button ref={ref} className="rg-btn rg-btn--primary" onClick={onRestart}>Play Again</button>
      <button className="rg-btn" onClick={onMenu}>Back to games</button>
    </div>
  );
}
