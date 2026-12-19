import assert from "node:assert/strict";
import { test } from "node:test";
import { create, initState, nearestOption, pickEmergency, planScenario, scoreLanding } from "./emergencyLanding.js";
import { createRandom } from "../../platform/random.js";
import { createFlight, createTerrain, getAircraft, stepFlight } from "./flightKit.js";

const idle = { down: {}, pressed: {} };
const run = (g, seconds, input = idle) => { for (let i = 0; i < seconds * 60 && !g.over; i++) g.update(1 / 60, input); };
const make = (settings = {}) => create({ settings, random: createRandom(11) });

test("each emergency degrades the aircraft differently", () => {
  const engine = initState({ aircraft: "airliner", emergency: "engineOut" }, createRandom(1));
  assert.equal(engine.f.engine, 0);
  const hyd = initState({ aircraft: "airliner", emergency: "hydraulic" }, createRandom(1));
  assert.ok(hyd.f.control < 1 && !hyd.f.gearOk && hyd.f.engine === 1);
  const fuel = initState({ aircraft: "airliner", emergency: "fuelLow" }, createRandom(1));
  assert.ok(fuel.f.fuel < 10);
  assert.ok(["engineOut", "hydraulic", "fuelLow"].includes(pickEmergency("random", createRandom(4))));
});

test("the nearest strip is inside glide range at the start and the scenario scales with the aircraft", () => {
  for (const id of ["light", "airliner", "fighter", "glider"]) {
    const s = initState({ aircraft: id, emergency: "engineOut" }, createRandom(2));
    const near = nearestOption(createTerrain(s.terrainDef), s.f, getAircraft(id));
    assert.ok(near.reachable, `${id} should reach the closest option`);
  }
  const a = planScenario(getAircraft("light"), {}, createRandom(3)), b = planScenario(getAircraft("airliner"), {}, createRandom(3));
  assert.ok(b.terrainDef.runways[1].x0 > a.terrainDef.runways[1].x0);
});

test("fuel exhaustion causes a flameout that removes thrust", () => {
  const ac = getAircraft("light");
  const f = createFlight(ac, { y: 800, speed: 50, throttle: 1, fuelFrac: 0.01, gearDown: false });
  const ev = [];
  for (let i = 0; i < 600; i++) ev.push(...stepFlight(f, ac, 1 / 60, { throttleSet: 1 }, {}));
  assert.ok(ev.some((e) => e.type === "flameout"));
  assert.equal(f.fuel, 0);
});

test("a smooth gear-down runway landing scores more than a rough belly landing", () => {
  const ac = getAircraft("light");
  const good = createFlight(ac, {});
  const smooth = scoreLanding(ac, good, { vn: 0.8, gearDown: true }, "runway");
  const rough = createFlight(ac, {}); rough.hp = ac.hp * 0.45;
  const bad = scoreLanding(ac, rough, { vn: 3.9, gearDown: false }, "ground");
  assert.ok(smooth.total > bad.total && smooth.survivors === ac.pax && bad.survivors < ac.pax);
  rough.crashed = true;
  assert.equal(scoreLanding(ac, rough, null, "ground").total, 0);
});

test("gliding onto a strip with gear down ends in a completed safe landing", () => {
  const g = make({ aircraft: "light", emergency: "engineOut", terrain: "plains" });
  const s = g.state, strip = createTerrain(s.terrainDef).runways[1];
  Object.assign(s.f, { onGround: false, airTime: 5, x: strip.x0 + 150, y: strip.y + 40, vx: 36, vy: -1.2, pitch: 0.03, gearDown: true });
  run(g, 60, { down: { brake: true }, pressed: {} });
  assert.ok(g.over?.completed, g.over?.summary);
  assert.ok(g.score > 600);
});

test("crashing into terrain ends the run with a zero score", () => {
  const g = make({ aircraft: "light", emergency: "engineOut", terrain: "hills" });
  Object.assign(g.state.f, { y: 300, vx: 30, vy: -60, pitch: -1.1 });
  run(g, 30);
  assert.ok(g.over && !g.over.completed);
  assert.equal(g.score, 0);
});

test("hydraulic failure needs the gear to be cranked down by holding action", () => {
  const g = make({ aircraft: "cargo", emergency: "hydraulic" });
  assert.equal(g.state.f.gearOk, false);
  run(g, 6, { down: { action: true }, pressed: {} });
  assert.ok(g.state.f.gearOk && g.state.f.gearDown);
});

test("snapshot round-trips", () => {
  const g = make({ aircraft: "glider", emergency: "engineOut" });
  run(g, 3);
  const again = create({ settings: { aircraft: "glider" }, saved: g.snapshot(), random: createRandom(1) });
  assert.equal(again.state.f.y, g.state.f.y);
  assert.equal(again.state.emergency, "engineOut");
});
