// Runtime registry: game id -> how to load/run it. Game metadata (title, category, settings, controls)
// comes from the database via GET /api/games; this file only knows how to *run* each game.
//   { kind: 'custom', load }  load() resolves to a module whose default export is a React component ({ onExit })
//   { kind: 'canvas', load }  default export is a canvas game module
//   { kind: 'ui',     load }  default export is a React component rendered inside the shell
// To add a game: create its module, list it in its category's index.js, add its entry to server/catalog/.
import crash from "./crash/index.js";
import driving from "./driving/index.js";
import finance from "./finance/index.js";
import flight from "./flight/index.js";
import simulation from "./simulation/index.js";

export const GAME_MODULES = {
  // The original racing game keeps its own page and hooks; it is launched as-is.
  racing: { kind: "custom", load: () => import("./racing/RacingGame.jsx") },
  ...driving,
  ...crash,
  ...flight,
  ...finance,
  ...simulation,
};
