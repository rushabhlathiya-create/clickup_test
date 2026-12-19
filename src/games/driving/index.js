// Maps game ids to their module loaders. See src/games/README.md.
export default {
  "highway-racing": { kind: "canvas", load: () => import("./highwayRacing.js") },
  "street-racing": { kind: "canvas", load: () => import("./streetRacing.js") },
  "drift-racing": { kind: "canvas", load: () => import("./driftRacing.js") },
  "car-parking": { kind: "canvas", load: () => import("./carParking.js") },
  "open-world-driving": { kind: "canvas", load: () => import("./openWorldDriving.js") },
};
