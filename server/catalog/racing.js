// Racing & Driving games. Each entry is one game's server-side configuration; the frontend
// receives it through GET /api/games and renders settings/controls from it.
//
// Entry shape (see server/catalog/index.js for validation):
//   id, title, description, difficulty ('easy'|'medium'|'hard'), thumbnail 'emoji|#from|#to',
//   featured?, config: {
//     kind: 'canvas' | 'ui' | 'custom',   how the frontend runs it
//     maxScore, maxScorePerSecond,        server plausibility caps (score <= maxScorePerSecond*seconds + slack)
//     goalScore,                          score that unlocks the "goal" achievement
//     canComplete,                        true if a run can end as "completed" (win)
//     settings: [{ key, label, type: 'boolean'|'select'|'range', default, options?, min?, max?, step? }],
//     controls: [{ keys, action }],       shown in the controls panel
//     touch: ['left','right','up','down','action', ...],  on-screen buttons on touch devices
//   }
export default [
  {
    id: "racing",
    title: "Car Racing",
    description: "Dodge traffic at top speed. How far can you go?",
    difficulty: "medium",
    thumbnail: "🏁|#0f172a|#ef4444",
    featured: true,
    config: {
      kind: "custom",
      scoring: "distance",
      goalScore: 500,
      settings: [{ key: "sound", label: "Sound", type: "boolean", default: true }],
      controls: [
        { keys: "← →", action: "Steer" },
        { keys: "↑ / ↓", action: "Speed up / slow down" },
        { keys: "P / Esc", action: "Pause" },
      ],
      touch: [],
    },
  },
  {
    id: "highway-racing",
    title: "Highway Racing",
    description: "Weave through five lanes of traffic, grab near-miss bonuses and burn your nitro.",
    difficulty: "medium",
    thumbnail: "🛣️|#1e293b|#22d3ee",
    config: {
      kind: "canvas",
      maxScore: 200000,
      maxScorePerSecond: 400,
      goalScore: 1000,
      settings: [
        { key: "vehicle", label: "Vehicle", type: "select", default: "sports", options: [{ value: "sports", label: "Sports car" }, { value: "muscle", label: "Muscle car" }, { value: "hatchback", label: "Hatchback" }] },
        { key: "traffic", label: "Traffic", type: "select", default: "normal", options: [{ value: "light", label: "Light" }, { value: "normal", label: "Normal" }, { value: "heavy", label: "Heavy" }] },
      ],
      controls: [
        { keys: "← → / A D", action: "Change lanes" },
        { keys: "↑ / W", action: "Accelerate" },
        { keys: "↓ / S", action: "Brake" },
        { keys: "Shift", action: "Nitro boost" },
      ],
      touch: ["left", "right", "up", "down", "boost"],
    },
  },
  {
    id: "street-racing",
    title: "Street Racing",
    description: "Night city street, five rivals and a nitro tank. Finish in the top three to win the race.",
    difficulty: "medium",
    thumbnail: "🌃|#0f172a|#a855f7",
    config: {
      kind: "canvas",
      maxScore: 2000,
      maxScorePerSecond: 60,
      goalScore: 1300,
      canComplete: true,
      settings: [
        { key: "vehicle", label: "Car", type: "select", default: "tuner", options: [{ value: "tuner", label: "Tuner" }, { value: "muscle", label: "Muscle car" }, { value: "gt", label: "GT coupe" }] },
        { key: "difficulty", label: "Opponents", type: "select", default: "pro", options: [{ value: "rookie", label: "Rookie" }, { value: "pro", label: "Pro" }, { value: "legend", label: "Legend" }] },
      ],
      controls: [
        { keys: "← → / A D", action: "Steer" },
        { keys: "↑ / W", action: "Accelerate" },
        { keys: "↓ / S", action: "Brake" },
        { keys: "Shift", action: "Nitro boost" },
      ],
      touch: ["left", "right", "up", "down", "boost"],
    },
  },
  {
    id: "drift-racing",
    title: "Drift Racing",
    description: "Slide a top-down car round a walled circuit. Angle x speed x combo is your score; hit a wall and lose the chain.",
    difficulty: "hard",
    thumbnail: "💨|#1f2937|#f43f5e",
    config: {
      kind: "canvas",
      maxScore: 25000,
      maxScorePerSecond: 200,
      goalScore: 3000,
      settings: [
        { key: "vehicle", label: "Car", type: "select", default: "rwd", options: [{ value: "rwd", label: "RWD drifter" }, { value: "awd", label: "AWD rally" }, { value: "muscle", label: "Muscle car" }] },
        { key: "track", label: "Circuit", type: "select", default: "speedway", options: [{ value: "speedway", label: "Speedway" }, { value: "clover", label: "Clover" }, { value: "twisty", label: "Twisty" }] },
        { key: "duration", label: "Run length", type: "select", default: "90", options: [{ value: "60", label: "60 seconds" }, { value: "90", label: "90 seconds" }, { value: "120", label: "120 seconds" }] },
      ],
      controls: [
        { keys: "← → / A D", action: "Steer" },
        { keys: "↑ / W", action: "Throttle" },
        { keys: "↓ / S", action: "Brake / reverse" },
        { keys: "Ctrl / X / Space", action: "Handbrake (start a drift)" },
      ],
      touch: ["left", "right", "up", "down", "brake"],
    },
  },
  {
    id: "car-parking",
    title: "Car Parking Simulator",
    description: "Low-speed parking across five levels: reverse into bays between parked cars, parallel park and squeeze into garages.",
    difficulty: "medium",
    thumbnail: "🅿️|#1e3a8a|#38bdf8",
    config: {
      kind: "canvas",
      maxScore: 4500,
      maxScorePerSecond: 250,
      goalScore: 2800,
      canComplete: true,
      settings: [
        { key: "vehicle", label: "Vehicle", type: "select", default: "compact", options: [{ value: "compact", label: "Compact" }, { value: "sedan", label: "Sedan" }, { value: "van", label: "Delivery van" }] },
        { key: "difficulty", label: "Difficulty", type: "select", default: "normal", options: [{ value: "easy", label: "Easy" }, { value: "normal", label: "Normal" }, { value: "hard", label: "Hard" }] },
        { key: "sensors", label: "Parking sensors", type: "boolean", default: true },
      ],
      controls: [
        { keys: "← → / A D", action: "Steer" },
        { keys: "↑ / W", action: "Drive forward" },
        { keys: "↓ / S", action: "Brake, then reverse" },
        { keys: "Ctrl / X / Space", action: "Handbrake" },
      ],
      touch: ["left", "right", "up", "down", "brake"],
    },
  },
  {
    id: "open-world-driving",
    title: "Open World Driving",
    description: "Roam a procedural city: race checkpoints or run parcel deliveries against the clock, dodging traffic and buildings.",
    difficulty: "medium",
    thumbnail: "🏙️|#0f766e|#fbbf24",
    config: {
      kind: "canvas",
      maxScore: 4000,
      maxScorePerSecond: 100,
      goalScore: 1600,
      canComplete: true,
      settings: [
        { key: "vehicle", label: "Vehicle", type: "select", default: "coupe", options: [{ value: "coupe", label: "Coupe" }, { value: "van", label: "Delivery van" }, { value: "truck", label: "Pickup truck" }] },
        { key: "mode", label: "Mode", type: "select", default: "rally", options: [{ value: "rally", label: "Checkpoint rally" }, { value: "delivery", label: "Parcel delivery" }] },
        { key: "weather", label: "Weather", type: "select", default: "clear", options: [{ value: "clear", label: "Clear" }, { value: "rain", label: "Rain" }, { value: "night", label: "Night" }] },
        { key: "traffic", label: "Traffic", type: "select", default: "normal", options: [{ value: "light", label: "Light" }, { value: "normal", label: "Normal" }, { value: "heavy", label: "Heavy" }] },
        { key: "difficulty", label: "Difficulty", type: "select", default: "normal", options: [{ value: "easy", label: "Easy" }, { value: "normal", label: "Normal" }, { value: "hard", label: "Hard" }] },
      ],
      controls: [
        { keys: "← → / A D", action: "Steer" },
        { keys: "↑ / W", action: "Accelerate" },
        { keys: "↓ / S", action: "Brake / reverse" },
        { keys: "Shift", action: "Nitro" },
        { keys: "Ctrl / X", action: "Handbrake" },
      ],
      touch: ["left", "right", "up", "down", "boost", "brake"],
    },
  },
];
