// Tiny WebAudio helper for game effects. Safe to call anywhere; silent when unsupported or disabled.
let ctx;
let masterOn = true; // account-wide "game sound effects" preference
export const setMasterSound = (on) => {
  masterOn = on;
};
export function beep(freq = 440, duration = 0.08, { type = "square", volume = 0.04, enabled = true } = {}) {
  if (!enabled || !masterOn) return;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {
    /* audio unavailable */
  }
}
