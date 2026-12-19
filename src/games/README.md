# Adding a game

A game = one catalog entry (server) + one module (frontend) + one registry line. The shell
(`src/platform/GameShell.jsx`) provides start / pause / resume / restart / exit, settings,
controls panel, touch buttons, session tracking, progress saving, results, leaderboard and achievements.
A game only implements gameplay.

1. **Catalog** - add an entry to `server/catalog/<category>.js` (see the header comment in `racing.js`),
   then `npm run db:setup` syncs it into MySQL. Settings declared there (boolean/select/range) are rendered
   by the shell, validated by the API and passed to your game as `settings`.
2. **Module** - `src/games/<category>/<name>.js` (canvas) or `.jsx` (UI game).
3. **Registry** - add `'<id>': { kind: 'canvas' | 'ui', load: () => import('./<name>.js') }` to
   `src/games/<category>/index.js`.

## Canvas game contract (`kind: 'canvas'`)

```js
export default {
  width: 800, height: 480,                 // logical size; the shell scales the canvas
  create({ settings, saved, random }) {    // new run; `saved` = your last snapshot() or null; random = seeded PRNG
    return {
      update(dt, input) {},                // fixed step (1/60 s). input.down.left|right|up|down|action|boost|brake|extra|extra2,
                                           // input.pressed.* (true only on the press frame), input.pointer {x,y,down,clicked} in logical px
      render(ctx) {},                      // draw the whole frame (ctx is 2D, size = width x height)
      get score() {},                      // number, shown in HUD and submitted
      level: 1,                            // optional
      hud() { return [{ label: 'Speed', value: 120 }]; },   // extra HUD items (cheap; called ~8x/s)
      over: null,                          // set to { completed: boolean, summary: string } to end the run
      snapshot() { return {}; },           // optional: plain JSON (<20 KB) for "continue saved game"
    };
  },
};
```

Keep simulation state in plain objects and put pure logic in functions you can unit-test
(`node --test`, no DOM). `render` must not mutate game state.

## UI game contract (`kind: 'ui'`, cards / finance / management games)

Default export is a React component:
`({ settings, saved, paused, onScore(n), onSnapshot(fn), onFinish({ score, completed, summary, level }) })`.
Call `onSnapshot(() => plainJsonState)` once (and again if you replace it) to enable saving; call `onFinish` once when the run
ends. Timers/ticks must stop while `paused`. Put rules in a pure `*Logic.js` module with tests; keep the component thin and memoised.
Components render inside a tall scrolling stage (about 800px high); use the `--gx-*` CSS variables from `src/platform/shell.css`.

## Server plausibility

Scores are computed client-side, so the API caps them: `config.maxScore` and
`config.maxScorePerSecond` (score <= maxScorePerSecond * seconds-since-start + 50). Set both honestly for each game.
