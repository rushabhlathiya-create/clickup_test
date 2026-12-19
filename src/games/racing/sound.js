// Tiny WebAudio sound kit. Every call is a safe no-op when audio is unavailable or muted.
let ctx = null;
let enabled = true;
let engine = null;

function ensure() {
  if (ctx) return ctx;
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    ctx = null;
  }
  return ctx;
}

const safe = (fn) => {
  try {
    fn();
  } catch {
    /* audio is best-effort */
  }
};

function tone({ freq, to = freq, dur = 0.15, type = "square", vol = 0.06 }) {
  const c = ensure();
  if (!c || !enabled) return;
  safe(() => {
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur);
  });
}

function crash() {
  const c = ensure();
  if (!c || !enabled) return;
  safe(() => {
    const len = Math.floor(c.sampleRate * 0.6);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = buf;
    g.gain.value = 0.35;
    src.connect(g).connect(c.destination);
    src.start();
  });
  tone({ freq: 160, to: 40, dur: 0.5, type: "sawtooth", vol: 0.12 });
}

const EFFECTS = {
  start: () => {
    tone({ freq: 330, dur: 0.12 });
    setTimeout(() => tone({ freq: 440, dur: 0.12 }), 120);
    setTimeout(() => tone({ freq: 660, dur: 0.25 }), 240);
  },
  pause: () => tone({ freq: 440, to: 220, dur: 0.15 }),
  resume: () => tone({ freq: 220, to: 440, dur: 0.15 }),
  boost: () => tone({ freq: 180, to: 520, dur: 0.3, type: "sawtooth", vol: 0.04 }),
  crash,
};

export const play = (name) => EFFECTS[name]?.();

// Must be called from a user gesture so browsers allow audio.
export function unlock() {
  const c = ensure();
  if (c?.state === "suspended") safe(() => c.resume());
}

export function setEnabled(on) {
  enabled = on;
  if (!on) stopEngine();
}

export function startEngine() {
  const c = ensure();
  if (!c || !enabled || engine) return;
  safe(() => {
    const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = "sawtooth";
    f.type = "lowpass";
    f.frequency.value = 500;
    g.gain.value = 0.035;
    o.connect(f).connect(g).connect(c.destination);
    o.start();
    engine = { o, g };
  });
}

export function setEngineSpeed(kmh) {
  if (engine && ctx) safe(() => engine.o.frequency.setTargetAtTime(45 + kmh * 0.8, ctx.currentTime, 0.08));
}

export function stopEngine() {
  if (!engine) return;
  const { o, g } = engine;
  engine = null;
  safe(() => {
    g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    o.stop(ctx.currentTime + 0.3);
  });
}
