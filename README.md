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
- Users: `GET|PATCH|DELETE /users/me`
- Games: `GET /games`, `GET /games/:game/data`
- Scores: `POST|GET /games/:game/scores`, `DELETE /games/:game/scores/:id`
- Leaderboard: `GET /games/:game/leaderboard?period=all|week|day&limit=`
- Progress: `GET|PUT|DELETE /games/:game/progress`; preferences: `PATCH /games/:game/prefs`

## Games

After login a game selection screen is shown. The Racing Car Game (Turbo Racer) is built with React hooks:
steer with the arrow keys (Left/Right), Up/Down change speed, P or Esc pauses; on-screen buttons appear on touch devices.

Game data (scores, stats, saved in-progress race, sound preference) is stored per user in MySQL via the API.
`npm test` runs the engine tests and the API integration tests (the latter need a reachable MySQL with the schema
applied; `DB_NAME` must end in `_test`, e.g. `DB_NAME=racing_test npm run db:setup && DB_NAME=racing_test npm test`).
