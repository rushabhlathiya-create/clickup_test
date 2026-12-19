// Keyboard / touch / pointer input shared by every canvas game.
// `down[name]` is true while a logical control is held; `pressed[name]` is true for the frame it went down.
// Logical names: left right up down action boost brake extra (+ pointer).
const KEYMAP = {
  ArrowLeft: "left", a: "left", A: "left",
  ArrowRight: "right", d: "right", D: "right",
  ArrowUp: "up", w: "up", W: "up",
  ArrowDown: "down", s: "down", S: "down",
  " ": "action", Enter: "action",
  Shift: "boost",
  Control: "brake", x: "brake", X: "brake",
  e: "extra", E: "extra", q: "extra2", Q: "extra2",
};

export const CONTROL_NAMES = ["left", "right", "up", "down", "action", "boost", "brake", "extra", "extra2"];

export function createInput() {
  const down = Object.fromEntries(CONTROL_NAMES.map((n) => [n, false]));
  const pressed = Object.fromEntries(CONTROL_NAMES.map((n) => [n, false]));
  const held = new Map(); // source -> Set of names (keyboard keys / touch buttons) so releases don't clash
  const pointer = { x: 0, y: 0, down: false, clicked: false, inside: false };

  const recompute = () => {
    for (const n of CONTROL_NAMES) down[n] = false;
    for (const names of held.values()) for (const n of names) down[n] = true;
  };
  const press = (source, name) => {
    if (!name) return;
    const set = held.get(source) ?? new Set();
    if (!set.has(name) && !down[name]) pressed[name] = true;
    set.add(name);
    held.set(source, set);
    down[name] = true;
  };
  const release = (source) => {
    held.delete(source);
    recompute();
  };

  return {
    down,
    pressed,
    pointer,
    keyDown(e) {
      const name = KEYMAP[e.key];
      if (!name) return false;
      if (e.repeat) return true;
      press(`key:${e.code || e.key}`, name); // by physical key so Shift + letter releases correctly
      return true;
    },
    keyUp(e) {
      release(`key:${e.code || e.key}`);
    },
    touchDown: (name) => press(`touch:${name}`, name),
    touchUp: (name) => release(`touch:${name}`),
    // Called once per frame by the runner after the game updated.
    endFrame() {
      for (const n of CONTROL_NAMES) pressed[n] = false;
      pointer.clicked = false;
    },
    reset() {
      held.clear();
      recompute();
      for (const n of CONTROL_NAMES) pressed[n] = false;
      pointer.down = pointer.clicked = false;
    },
  };
}
