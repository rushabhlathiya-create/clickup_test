// Maps game ids to their module loaders. See src/games/README.md.
export default {
  "car-crash-simulator": { kind: "canvas", load: () => import("./carCrashSimulator.js") },
  "car-destruction": { kind: "canvas", load: () => import("./carDestruction.js") },
  "vehicle-damage": { kind: "canvas", load: () => import("./vehicleDamage.js") },
  "demolition-derby": { kind: "canvas", load: () => import("./demolitionDerby.js") },
  "crash-testing": { kind: "canvas", load: () => import("./crashTesting.js") },
  "stunt-car": { kind: "canvas", load: () => import("./stuntCar.js") },
};
