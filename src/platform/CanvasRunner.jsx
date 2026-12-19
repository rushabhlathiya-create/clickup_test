import { memo, useEffect, useRef } from "react";
import { createInput } from "./input.js";
import { createRandom } from "./random.js";

const STEP = 1 / 60;

// Runs a canvas game module (see src/games/README.md for the contract).
// Fixed-timestep update, requestAnimationFrame render, HUD published at ~8 Hz to avoid re-renders.
function CanvasRunner({ module, settings, saved, paused, inputRef, snapshotRef, onHud, onFinish, onBadSave }) {
  const canvasRef = useRef(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const cb = useRef({ onHud, onFinish, onBadSave });
  cb.current = { onHud, onFinish, onBadSave };
  const { width = 800, height = 480 } = module;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const input = inputRef.current;
    let game;
    try {
      game = module.create({ settings, saved, random: createRandom() });
      game.hud?.();
    } catch (err) {
      // A saved run that no longer fits this game (old build / corrupt): drop it and start fresh.
      if (!saved) throw err;
      cb.current.onBadSave?.();
      game = module.create({ settings, saved: null, random: createRandom() });
    }
    snapshotRef.current = game.snapshot ? () => game.snapshot() : null;

    const toLogical = (e) => {
      const r = canvas.getBoundingClientRect();
      input.pointer.x = ((e.clientX - r.left) / r.width) * width;
      input.pointer.y = ((e.clientY - r.top) / r.height) * height;
    };
    const onMove = (e) => { toLogical(e); input.pointer.inside = true; };
    const onDown = (e) => { toLogical(e); input.pointer.inside = true; input.pointer.down = true; input.pointer.clicked = true; canvas.setPointerCapture?.(e.pointerId); };
    const onUp = () => { input.pointer.down = false; };
    const onLeave = () => { input.pointer.inside = false; };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("pointerleave", onLeave);

    let raf, last = performance.now(), acc = 0, lastHud = 0, done = false;
    const publishHud = () => cb.current.onHud({ score: Math.round(game.score), level: game.level ?? null, items: game.hud?.() ?? [] });
    publishHud();

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (!pausedRef.current && !done) {
        acc += dt;
        let steps = 0;
        while (acc >= STEP && steps++ < 5) {
          game.update(STEP, input);
          input.endFrame();
          acc -= STEP;
          if (game.over) break;
        }
        if (game.over && !done) {
          done = true;
          publishHud();
          cb.current.onFinish({ score: game.score, level: game.level ?? 1, completed: !!game.over.completed, summary: game.over.summary ?? "" });
        }
        if (now - lastHud > 120) {
          lastHud = now;
          publishHud();
        }
      }
      ctx.save();
      game.render(ctx);
      ctx.restore();
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      snapshotRef.current = null;
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
    };
    // The game is created once per run (the parent remounts this component with a new key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={canvasRef} className="gx-canvas" width={width} height={height} aria-label="Game view" />;
}

export default memo(CanvasRunner);
