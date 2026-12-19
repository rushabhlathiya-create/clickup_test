import { Suspense, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { GAMES } from "../games/registry.js";
import { getRacingData } from "../data/gameDb.js";
import RacingThumbnail from "./RacingThumbnail.jsx";
import "./gameSelect.css";

const THUMBS = { racing: RacingThumbnail };

export default function GameSelect() {
  const { user, logout } = useAuth();
  const [activeId, setActiveId] = useState(null);
  const active = GAMES.find((g) => g.id === activeId);

  if (active) {
    return (
      <Suspense fallback={<p className="muted">Loading game…</p>}>
        <active.Component onExit={() => setActiveId(null)} />
      </Suspense>
    );
  }

  const best = getRacingData(user.email).highScore;
  return (
    <main className="select">
      <header className="select__head">
        <div>
          <h1>Welcome, {user.name}</h1>
          <p className="muted">Which game would you like to play?</p>
        </div>
        <button className="select__logout" onClick={logout}>Log out</button>
      </header>
      <section className="select__grid" aria-label="Available games">
        {GAMES.map((game) => {
          const Thumb = THUMBS[game.id];
          return (
            <article className="gcard" key={game.id}>
              <div className="gcard__thumb"><Thumb /></div>
              <div className="gcard__body">
                <h2>{game.title}</h2>
                <p className="muted">{game.description}</p>
                {game.id === "racing" && <p className="gcard__best">Your best: <strong>{best}</strong></p>}
                <button onClick={() => setActiveId(game.id)}>Play Now</button>
              </div>
            </article>
          );
        })}
      </section>
    </main>
  );
}
