// Evaluates achievements after a finished run, inside the caller's transaction.
// Returns the achievements newly unlocked by this run.
export async function unlockAchievements(c, userId, gameId, { score, completed }) {
  const [[mine]] = await c.execute("SELECT games_played, completions FROM user_game_stats WHERE user_id = ? AND game_id = ?", [userId, gameId]);
  const [[all]] = await c.execute(
    `SELECT COUNT(*) AS distinctGames, COALESCE(SUM(total_seconds), 0) AS totalSeconds, COALESCE(SUM(games_played), 0) AS totalRuns
       FROM user_game_stats WHERE user_id = ? AND games_played > 0`,
    [userId]
  );
  const [candidates] = await c.execute(
    `SELECT a.id, a.game_id, a.title, a.description, a.icon, a.metric, a.threshold, a.points FROM achievements a
      WHERE (a.game_id = ? OR a.game_id IS NULL)
        AND NOT EXISTS (SELECT 1 FROM user_achievements ua WHERE ua.user_id = ? AND ua.achievement_id = a.id)`,
    [gameId, userId]
  );
  const value = {
    games_played: Number(mine?.games_played ?? 0),
    score,
    completed: Number(mine?.completions ?? 0),
    distinct_games: Number(all.distinctGames),
    total_seconds: Number(all.totalSeconds),
    total_runs: Number(all.totalRuns),
  };
  const unlocked = [];
  for (const a of candidates.filter((x) => value[x.metric] >= x.threshold)) {
    // Only report achievements this request actually inserted (a concurrent run may have won the race).
    const [ins] = await c.execute("INSERT IGNORE INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, UTC_TIMESTAMP())", [userId, a.id]);
    if (ins.affectedRows) unlocked.push(a);
  }
  return unlocked.map((a) => ({ id: a.id, gameId: a.game_id, title: a.title, description: a.description, icon: a.icon, points: a.points }));
}
