-- Idempotent schema. Run with: npm run db:setup

CREATE TABLE IF NOT EXISTS users (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(100) NOT NULL,
  email           VARCHAR(254) NOT NULL,
  password_hash   VARCHAR(255) NOT NULL,
  failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_failed_at  DATETIME NULL,
  locked_until    DATETIME NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS games (
  id    VARCHAR(32) NOT NULL,
  title VARCHAR(100) NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO games (id, title) VALUES ('racing', 'Racing Car Game');

-- One row per finished run.
CREATE TABLE IF NOT EXISTS scores (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  game_id    VARCHAR(32) NOT NULL,
  score      INT UNSIGNED NOT NULL,
  level      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  distance   INT UNSIGNED NOT NULL DEFAULT 0,
  run_id     CHAR(32) NULL, -- client-generated; makes score submission idempotent
  played_at  DATETIME(3) NULL, -- when the run finished (created_at is when it was stored)
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_scores_run (user_id, game_id, run_id),
  KEY idx_scores_game_score (game_id, score),
  KEY idx_scores_user_game_time (user_id, game_id, created_at),
  CONSTRAINT fk_scores_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_scores_game FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Per-user, per-game aggregates + preferences (kept in sync with `scores` transactionally).
CREATE TABLE IF NOT EXISTS user_game_stats (
  user_id        INT UNSIGNED NOT NULL,
  game_id        VARCHAR(32) NOT NULL,
  high_score     INT UNSIGNED NOT NULL DEFAULT 0,
  best_at        DATETIME NULL,
  games_played   INT UNSIGNED NOT NULL DEFAULT 0,
  total_distance BIGINT UNSIGNED NOT NULL DEFAULT 0,
  prefs          JSON NULL,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, game_id),
  KEY idx_stats_leaderboard (game_id, high_score DESC, best_at),
  CONSTRAINT fk_stats_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_stats_game FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Saved in-progress run (at most one per user per game).
CREATE TABLE IF NOT EXISTS game_progress (
  user_id    INT UNSIGNED NOT NULL,
  game_id    VARCHAR(32) NOT NULL,
  state      JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, game_id),
  CONSTRAINT fk_progress_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_progress_game FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
