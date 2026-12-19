import "../platform/shell.css";
import { memo, useDeferredValue, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import GameCard, { Difficulty } from "./GameCard.jsx";
import GameRow from "./GameRow.jsx";
import GameThumb from "./GameThumb.jsx";
import "./dashboard.css";

const byRecent = (a, b) => (b.you?.lastPlayedAt ?? 0) - (a.you?.lastPlayedAt ?? 0);

// Recommend unplayed games from the categories the user plays most; fall back to popular ones.
export function recommend(games, limit = 8) {
  const affinity = {};
  for (const g of games) if (g.you?.gamesPlayed) affinity[g.category] = (affinity[g.category] ?? 0) + g.you.gamesPlayed;
  const unplayed = games.filter((g) => !g.you?.gamesPlayed);
  return [...unplayed]
    .sort((a, b) => (affinity[b.category] ?? 0) - (affinity[a.category] ?? 0) || b.plays - a.plays || a.title.localeCompare(b.title))
    .slice(0, limit);
}

export function searchGames(games, query, categoryTitles) {
  const q = query.trim().toLowerCase();
  if (!q) return games;
  return games.filter((g) => `${g.title} ${g.description} ${categoryTitles[g.category] ?? ""} ${g.difficulty}`.toLowerCase().includes(q));
}

function Hero({ game, onPlay }) {
  return (
    <section className="hero" aria-label="Featured game">
      <div className="hero__art"><GameThumb game={game} /></div>
      <div className="hero__body">
        <span className="hero__tag">★ Featured</span>
        <h2>{game.title}</h2>
        <p>{game.description}</p>
        <div className="hero__row">
          <Difficulty level={game.difficulty} />
          <button className="gx-btn gx-btn--primary" onClick={() => onPlay(game.id)}>Play now</button>
        </div>
      </div>
    </section>
  );
}

function Dashboard({ games, categories, status, error, onPlay, onProfile, onRetry }) {
  const { user, logout } = useAuth();
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("all");
  const deferredQuery = useDeferredValue(query);

  const categoryTitles = useMemo(() => Object.fromEntries(categories.map((c) => [c.id, c.title])), [categories]);
  const featured = useMemo(() => games.filter((g) => g.featured).concat(games.filter((g) => !g.featured).sort((a, b) => b.plays - a.plays)).slice(0, 4), [games]);
  const recent = useMemo(() => games.filter((g) => g.you?.lastPlayedAt).sort(byRecent).slice(0, 8), [games]);
  const popular = useMemo(() => [...games].filter((g) => g.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, 8), [games]);
  const recommended = useMemo(() => recommend(games), [games]);
  const results = useMemo(() => searchGames(games, deferredQuery, categoryTitles), [games, deferredQuery, categoryTitles]);
  const [heroIndex, setHeroIndex] = useState(0);
  const searching = deferredQuery.trim() !== "";

  return (
    <div className="dash">
      <header className="dash__head">
        <a className="dash__brand" href="#/" aria-label="Home">🎮 <span>GameHub</span></a>
        <div className="dash__search">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search games, categories…" aria-label="Search games" />
        </div>
        <nav className="dash__nav" aria-label="Account">
          <button className="gx-btn gx-btn--ghost" onClick={onProfile}>👤 {user.name}</button>
          <button className="gx-btn gx-btn--ghost" onClick={logout}>Log out</button>
        </nav>
      </header>

      {status === "loading" && <p className="dash__msg" role="status">Loading games…</p>}
      {status === "error" && (
        <p className="dash__msg gx-error" role="alert">{error} <button className="gx-link" onClick={onRetry}>Retry</button></p>
      )}

      {status === "ready" && searching && (
        <section aria-label="Search results">
          <h2 className="dash__h">{results.length} result{results.length === 1 ? "" : "s"} for “{deferredQuery.trim()}”</h2>
          {results.length === 0 ? <p className="gx-muted">No games match your search.</p> : (
            <div className="dash__grid">{results.map((g) => <GameCard key={g.id} game={g} onPlay={onPlay} categoryTitle={categoryTitles[g.category]} />)}</div>
          )}
        </section>
      )}

      {status === "ready" && !searching && (
        <>
          {featured.length > 0 && (
            <>
              <Hero game={featured[heroIndex % featured.length]} onPlay={onPlay} />
              <div className="hero__dots" role="tablist" aria-label="Featured games">
                {featured.map((g, i) => (
                  <button key={g.id} role="tab" aria-selected={i === heroIndex % featured.length} aria-label={g.title} className="hero__dot" onClick={() => setHeroIndex(i)} />
                ))}
              </div>
            </>
          )}
          <div className="dash__chips" role="group" aria-label="Filter by category">
            <button className="gx-chip" aria-pressed={cat === "all"} onClick={() => setCat("all")}>All</button>
            {categories.map((c) => (
              <button key={c.id} className="gx-chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.icon} {c.title}</button>
            ))}
          </div>
          {cat === "all" && (
            <>
              <GameRow id="recent" title="Recently played" icon="🕘" games={recent} onPlay={onPlay} categoryTitles={categoryTitles} />
              <GameRow id="recommended" title="Recommended for you" icon="✨" games={recommended} onPlay={onPlay} categoryTitles={categoryTitles} />
              <GameRow id="popular" title="Popular" icon="🔥" games={popular} onPlay={onPlay} categoryTitles={categoryTitles} />
            </>
          )}
          {categories.filter((c) => cat === "all" || c.id === cat).map((c) => (
            <GameRow key={c.id} id={`cat-${c.id}`} title={c.title} subtitle={c.description} icon={c.icon} games={games.filter((g) => g.category === c.id)} onPlay={onPlay} />
          ))}
        </>
      )}
    </div>
  );
}
export default memo(Dashboard);
