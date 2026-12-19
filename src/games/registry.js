import { lazy } from "react";

// Add new games here; the selection screen renders whatever is listed.
export const GAMES = [
  {
    id: "racing",
    title: "Racing Car Game",
    description: "Dodge traffic at top speed. How far can you go?",
    Component: lazy(() => import("./racing/RacingGame.jsx")),
  },
];
