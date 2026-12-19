import { lazy, Suspense, useMemo } from "react";
import { GAME_MODULES } from "../games/registry.js";
import GameErrorBoundary from "./GameErrorBoundary.jsx";
import GameShell from "./GameShell.jsx";

// Single entry point for every Play button: picks the right runner for the game's kind.
export default function GameLauncher({ game, onExit }) {
  const entry = GAME_MODULES[game.id];
  const Custom = useMemo(() => (entry?.kind === "custom" ? lazy(entry.load) : null), [entry]);

  if (!entry) {
    return (
      <div className="gx-center">
        <p>{game.title} is not playable yet.</p>
        <button className="gx-btn" onClick={onExit}>Back to games</button>
      </div>
    );
  }
  if (Custom) {
    return (
      <GameErrorBoundary gameId={game.id} onExit={onExit}>
        <Suspense fallback={<p className="gx-center">Loading {game.title}…</p>}>
          <Custom onExit={onExit} />
        </Suspense>
      </GameErrorBoundary>
    );
  }
  return (
    <GameErrorBoundary gameId={game.id} onExit={onExit}>
      <GameShell game={game} entry={entry} onExit={onExit} />
    </GameErrorBoundary>
  );
}
