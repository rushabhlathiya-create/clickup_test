# clickup_test
## Login demo

Run `npm install` then `npm run dev`. Auth data (users, session) is stored in localStorage only.

This is a front-end demo with no real security: anyone with access to the browser can read or edit
localStorage and forge a session. Passwords are salted and hashed with PBKDF2, which needs a secure
context (HTTPS or localhost). Sign-up reveals whether an email is registered, which is a known
limitation without a backend.

## Games

After login a game selection screen is shown. The Racing Car Game (Turbo Racer) is built with React hooks:
steer with the arrow keys (Left/Right), Up/Down change speed, P or Esc pauses; on-screen buttons appear on touch devices.

Game data (high score, races played, last run, saved in-progress race, sound preference) is stored per user in
localStorage under the `game_db` key (see `src/data/gameDb.js`); there is no server database. Run `npm test` for engine tests.
