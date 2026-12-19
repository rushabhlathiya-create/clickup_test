import { CATEGORIES } from "./categories.js";
import crash from "./crash.js";
import finance from "./finance.js";
import flight from "./flight.js";
import racing from "./racing.js";
import simulation from "./simulation.js";

const BY_CATEGORY = {
  "racing-driving": racing,
  "crash-destruction": crash,
  flight,
  "card-finance": finance,
  "simulation-strategy": simulation,
};

export { CATEGORIES };

const DIFFICULTIES = ["easy", "medium", "hard"];
const SETTING_TYPES = ["boolean", "select", "range"];

// Flat, validated list of games with category + sort order attached.
export const GAME_CATALOG = CATEGORIES.flatMap((cat) =>
  BY_CATEGORY[cat.id].map((g, i) => {
    if (!/^[a-z0-9-]{2,32}$/.test(g.id)) throw new Error(`Bad game id: ${g.id}`);
    if (!DIFFICULTIES.includes(g.difficulty)) throw new Error(`${g.id}: bad difficulty`);
    for (const s of g.config.settings ?? []) {
      if (!SETTING_TYPES.includes(s.type)) throw new Error(`${g.id}: bad setting type ${s.type}`);
    }
    return { featured: false, ...g, category: cat.id, sortOrder: i };
  })
);

// Fixed-name achievements for every game, plus a few platform-wide ones.
export function buildAchievements() {
  const list = [];
  for (const g of GAME_CATALOG) {
    list.push({ id: `${g.id}-first`, gameId: g.id, title: "First run", description: `Play ${g.title} once.`, icon: "🎮", metric: "games_played", threshold: 1, points: 10 });
    list.push({ id: `${g.id}-regular`, gameId: g.id, title: "Regular", description: `Play ${g.title} 10 times.`, icon: "🔁", metric: "games_played", threshold: 10, points: 40 });
    if (g.config.goalScore) {
      list.push({ id: `${g.id}-goal`, gameId: g.id, title: "High achiever", description: `Score ${g.config.goalScore}+ in ${g.title}.`, icon: "🏆", metric: "score", threshold: g.config.goalScore, points: 60 });
    }
    if (g.config.canComplete) {
      list.push({ id: `${g.id}-win`, gameId: g.id, title: "Mission complete", description: `Complete ${g.title} successfully.`, icon: "✅", metric: "completed", threshold: 1, points: 50 });
    }
  }
  list.push(
    { id: "platform-explorer", gameId: null, title: "Explorer", description: "Play 5 different games.", icon: "🧭", metric: "distinct_games", threshold: 5, points: 100 },
    { id: "platform-collector", gameId: null, title: "Collector", description: "Play 15 different games.", icon: "🗂️", metric: "distinct_games", threshold: 15, points: 250 },
    { id: "platform-marathon", gameId: null, title: "Marathon", description: "Play for one hour in total.", icon: "⏱️", metric: "total_seconds", threshold: 3600, points: 150 },
    { id: "platform-veteran", gameId: null, title: "Veteran", description: "Finish 50 runs across all games.", icon: "🎖️", metric: "total_runs", threshold: 50, points: 200 }
  );
  return list;
}
