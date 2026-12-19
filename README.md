# clickup_test
## Setup

Requires Node 22.9+ and MySQL 8.

1. `npm install`
2. Copy `.env.example` to `.env` and set `DB_USER` / `DB_PASSWORD` (both required; an empty password must be set explicitly as `DB_PASSWORD=`) and optionally `DB_NAME` (default `racing_games`).
3. `npm run db:setup` creates the database and tables (idempotent; see `server/schema.sql`).
4. Set `TRUST_PROXY` to the number of proxy hops in front of the API (`1` with the Vite dev proxy or one load balancer; `0` if exposed directly). Otherwise the per-IP login rate limit sees every user as one client.
5. `npm run server` starts the API on port 3001; `npm run dev` starts Vite, which proxies `/api` to it.

Auth uses server-side sessions: passwords are hashed with scrypt, session tokens are stored hashed in MySQL,
and repeated failed logins lock the account for 30s. Sign-up reveals whether an email is registered.

## API (all under `/api`, Bearer token except register/login/health)

- Auth: `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`
- Users: `GET|PATCH|DELETE /users/me`; `GET|PATCH /users/me/preferences`; `GET /users/me/stats`; `GET /users/me/history?game=&limit=&offset=`
- Catalog: `GET /games` (with your best score / last played / play counts), `GET /games/categories`, `GET /games/:game` (details + config)
- Sessions: `POST /games/:game/sessions` (start), `POST /games/:game/sessions/:id/finish` (score, completed, activeSeconds; idempotent; returns rank + newly unlocked achievements)
- Scores: `POST|GET /games/:game/scores` (distance-scored racing only), `DELETE /games/:game/scores/:id`
- Leaderboard: `GET /games/:game/leaderboard?period=all|week|day&limit=`
- Progress: `GET|PUT|DELETE /games/:game/progress`; per-game settings: `PATCH /games/:game/prefs` (validated against the game's catalog settings)
- Achievements: `GET /achievements?game=`

## Games

After login the dashboard (search, featured, recently played, recommended, popular, category rows) lists 29 games in five
categories. Every Play button opens `#/play/<id>`; the common shell (`src/platform/`) provides pause / resume / restart /
exit, settings, controls, touch buttons, progress saving, results, leaderboard and achievements. The original Racing Car Game
(Turbo Racer, `src/games/racing/`) is unchanged and launched through the same launcher.

Game metadata, settings, controls and score caps live in `server/catalog/*.js` and are synced into MySQL by `npm run db:setup`.
Scores are computed in the browser, so the API caps them per game (`maxScore`, `maxScorePerSecond` x server-measured session time).
To add a game see `src/games/README.md`.

`npm test` runs the game logic tests and the API integration tests (the latter need a reachable MySQL with the schema
applied; `DB_NAME` must end in `_test`, e.g. `DB_NAME=racing_test npm run db:setup && DB_NAME=racing_test npm test`).
