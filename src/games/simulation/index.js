// Maps game ids to their module loaders. See src/games/README.md.
export default {
  "city-builder": { kind: "canvas", load: () => import("./cityBuilder.js") },
  "business-management": { kind: "ui", load: () => import("./BusinessManagement.jsx") },
  "traffic-management": { kind: "canvas", load: () => import("./trafficManagement.js") },
  "construction-simulator": { kind: "canvas", load: () => import("./constructionSimulator.js") },
  "resource-management": { kind: "ui", load: () => import("./ResourceManagement.jsx") },
};
