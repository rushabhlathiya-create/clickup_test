import { memo, useRef } from "react";
import GameCard from "./GameCard.jsx";

// Horizontally scrolling row of game cards with arrow buttons (scroll-snap handles touch/trackpad).
function GameRow({ id, title, subtitle, icon, games, onPlay, categoryTitles }) {
  const ref = useRef(null);
  const scroll = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: "smooth" });
  if (!games.length) return null;
  return (
    <section className="row" id={id} aria-label={title}>
      <div className="row__head">
        <div>
          <h2>{icon && <span aria-hidden="true">{icon} </span>}{title}</h2>
          {subtitle && <p className="gx-muted">{subtitle}</p>}
        </div>
        <div className="row__nav">
          <button className="gx-btn gx-btn--ghost" onClick={() => scroll(-1)} aria-label={`Scroll ${title} left`}>‹</button>
          <button className="gx-btn gx-btn--ghost" onClick={() => scroll(1)} aria-label={`Scroll ${title} right`}>›</button>
        </div>
      </div>
      <div className="row__track" ref={ref} tabIndex={0}>
        {games.map((g) => <GameCard key={g.id} game={g} onPlay={onPlay} categoryTitle={categoryTitles?.[g.category]} />)}
      </div>
    </section>
  );
}
export default memo(GameRow);
