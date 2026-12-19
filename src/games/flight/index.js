// Maps game ids to their module loaders. See src/games/README.md.
export default {
  "plane-crash-simulator": { kind: "canvas", load: () => import("./planeCrashSimulator.js") },
  "flight-simulator": { kind: "canvas", load: () => import("./flightSimulator.js") },
  "emergency-landing": { kind: "canvas", load: () => import("./emergencyLanding.js") },
  "landing-challenge": { kind: "canvas", load: () => import("./landingChallenge.js") },
  "airplane-stunts": { kind: "canvas", load: () => import("./airplaneStunts.js") },
  "flight-control": { kind: "canvas", load: () => import("./flightControl.js") },
};
