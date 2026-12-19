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

CREATE TABLE IF NOT EXISTS game_categories (
  id          VARCHAR(32) NOT NULL,
  title       VARCHAR(100) NOT NULL,
  description VARCHAR(255) NOT NULL DEFAULT '',
  icon        VARCHAR(16) NOT NULL DEFAULT '',
  sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Game catalog. Rows are synced from server/catalog by `npm run db:setup`.
-- Columns added after the first release are also applied by server/setup.js for old databases.
CREATE TABLE IF NOT EXISTS games (
  id          VARCHAR(32) NOT NULL,
  title       VARCHAR(100) NOT NULL,
  category    VARCHAR(32) NOT NULL DEFAULT 'racing-driving',
  description VARCHAR(500) NOT NULL DEFAULT '',
  thumbnail   VARCHAR(100) NOT NULL DEFAULT '',
  status      ENUM('active','coming_soon','disabled') NOT NULL DEFAULT 'active',
  difficulty  ENUM('easy','medium','hard') NOT NULL DEFAULT 'medium',
  featured    TINYINT(1) NOT NULL DEFAULT 0,
  sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  config      JSON NULL,
  PRIMARY KEY (id),
  KEY idx_games_category (category, sort_order),
  CONSTRAINT fk_games_category FOREIGN KEY (category) REFERENCES game_categories (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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
  started_at DATETIME(3) NULL,
  duration_sec INT UNSIGNED NULL, -- active play time
  completed  TINYINT(1) NULL, -- NULL = game has no win/lose notion
  session_id INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_scores_run (user_id, game_id, run_id),
  UNIQUE KEY uq_scores_session (session_id),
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
  total_seconds  BIGINT UNSIGNED NOT NULL DEFAULT 0,
  completions    INT UNSIGNED NOT NULL DEFAULT 0,
  last_played_at DATETIME NULL,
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
  played_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, game_id),
  CONSTRAINT fk_progress_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_progress_game FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One row per started play session of a catalog game (racing records runs in `scores` only).
-- A session is finished once; finishing again returns the stored result (idempotent).
CREATE TABLE IF NOT EXISTS game_sessions (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  game_id    VARCHAR(32) NOT NULL,
  started_at DATETIME(3) NOT NULL,
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), -- when the start request arrived (started_at may be backdated)
  carried_seconds INT UNSIGNED NOT NULL DEFAULT 0, -- play time already spent in the run this session continues
  ended_at   DATETIME(3) NULL,
  status     ENUM('active','finished') NOT NULL DEFAULT 'active',
  PRIMARY KEY (id),
  KEY idx_sessions_user_game (user_id, game_id, started_at),
  CONSTRAINT fk_gsessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_gsessions_game FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS achievements (
  id          VARCHAR(64) NOT NULL,
  game_id     VARCHAR(32) NULL, -- NULL = platform-wide
  title       VARCHAR(100) NOT NULL,
  description VARCHAR(255) NOT NULL,
  icon        VARCHAR(16) NOT NULL DEFAULT '',
  metric      ENUM('games_played','score','completed','distinct_games','total_seconds','total_runs') NOT NULL,
  threshold   INT UNSIGNED NOT NULL,
  points      INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_ach_game (game_id),
  CONSTRAINT fk_ach_game FOREIGN KEY (game_id) REFERENCES games (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id        INT UNSIGNED NOT NULL,
  achievement_id VARCHAR(64) NOT NULL,
  unlocked_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, achievement_id),
  CONSTRAINT fk_uach_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_uach_ach FOREIGN KEY (achievement_id) REFERENCES achievements (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id    INT UNSIGNED NOT NULL,
  prefs      JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_uprefs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
