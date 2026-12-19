import { memo } from "react";
import RacingThumbnail from "./RacingThumbnail.jsx";

// Thumbnails are stored in the database as "emoji|#from|#to" and rendered as an SVG artwork tile.
function GameThumb({ game }) {
  if (game.id === "racing") return <RacingThumbnail />;
  const [icon = "🎮", from = "#334155", to = "#0f172a"] = (game.thumbnail || "").split("|");
  const gid = `tg-${game.id}`;
  return (
    <svg viewBox="0 0 300 180" role="img" aria-label={`${game.title} artwork`} className="thumb">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={from} /><stop offset="1" stopColor={to} /></linearGradient>
      </defs>
      <rect width="300" height="180" fill={`url(#${gid})`} />
      <g opacity="0.12" stroke="#fff" strokeWidth="2">
        {[0, 1, 2, 3, 4, 5].map((i) => <line key={i} x1={-40 + i * 70} y1="180" x2={60 + i * 70} y2="0" />)}
      </g>
      <text x="150" y="112" textAnchor="middle" fontSize="76">{icon}</text>
    </svg>
  );
}
export default memo(GameThumb);
