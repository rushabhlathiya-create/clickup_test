import { memo } from "react";
import GameThumb from "./GameThumb.jsx";

const LEVEL = { easy: 1, medium: 2, hard: 3 };

export const Difficulty = memo(function Difficulty({ level }) {
  return (
    <span className={`diff diff--${level}`} title={`Difficulty: ${level}`}>
      <span className="diff__bars" aria-hidden="true">
        {[1, 2, 3].map((n) => <i key={n} className={n <= LEVEL[level] ? "on" : ""} />)}
      </span>
      <span className="diff__label">{level}</span>
    </span>
  );
});

function GameCard({ game, onPlay, categoryTitle }) {
  const best = game.you?.highScore;
  return (
    <article className="gcard">
      <div className="gcard__thumb"><GameThumb game={game} /></div>
      <div className="gcard__body">
        <div className="gcard__meta">
          <Difficulty level={game.difficulty} />
          {categoryTitle && <span className="gcard__cat">{categoryTitle}</span>}
        </div>
        <h3>{game.title}</h3>
        <p className="gcard__desc">{game.description}</p>
        <div className="gcard__foot">
          <span className="gcard__best">{best > 0 ? <>Best <strong>{best.toLocaleString()}</strong></> : "Not played yet"}</span>
          <button className="gx-btn gx-btn--primary" onClick={() => onPlay(game.id)} aria-label={`Play ${game.title}`}>Play</button>
        </div>
      </div>
    </article>
  );
}
export default memo(GameCard);
