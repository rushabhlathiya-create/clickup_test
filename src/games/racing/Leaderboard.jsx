import { useEffect, useState } from "react";
import { getLeaderboard } from "../../data/gameDb.js";

const PERIODS = [["all", "All time"], ["week", "Week"], ["day", "Today"]];

export default function Leaderboard({ game, refreshKey }) {
  const [period, setPeriod] = useState("all");
  const [board, setBoard] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getLeaderboard(game, { period, limit: 10 })
      .then((b) => !cancelled && (setBoard(b), setError("")))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [game, period, refreshKey]);

  return (
    <section className="board" aria-label="Leaderboard">
      <h2>Leaderboard</h2>
      <div className="board__tabs" role="group" aria-label="Period">
        {PERIODS.map(([id, label]) => (
          <button key={id} className="rg-btn rg-btn--ghost" aria-pressed={period === id} onClick={() => setPeriod(id)}>
            {label}
          </button>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {board && !board.entries.length && <p className="muted">No scores yet.</p>}
      {board && board.entries.length > 0 && (
        <ol className="board__list">
          {board.entries.map((e) => (
            <li key={`${e.rank}-${e.name}-${e.score}`} className={e.isYou ? "board__you" : undefined}>
              <span>#{e.rank}</span>
              <span className="board__name">{e.name}{e.isYou ? " (you)" : ""}</span>
              <strong>{e.score}</strong>
            </li>
          ))}
        </ol>
      )}
      {board?.you && !board.entries.some((e) => e.isYou) && (
        <p className="muted">Your rank: #{board.you.rank} ({board.you.score})</p>
      )}
    </section>
  );
}
