import { CAR } from "./engine.js";
import { CAR_HTML } from "./CarMarkup.js";

export const MARK_PERIOD = 16; // stage-% between lane dashes
export const SCENERY_PERIOD = 50; // stage-% before the tree pattern repeats

const shift = (scroll, period) => (((scroll % period) / (100 + period)) * 100).toFixed(3);

// Imperative DOM updates for the per-frame work, so React never re-renders during play.
export function createRenderer({ marks, scenery, player, enemyLayer }) {
  const els = new Map();
  let lastScroll = -1;
  return {
    render(s) {
      if (s.scroll !== lastScroll) {
        lastScroll = s.scroll;
        marks.style.transform = `translateY(${shift(s.scroll, MARK_PERIOD)}%)`;
        const sc = `translateY(${shift(s.scroll, SCENERY_PERIOD)}%)`;
        for (const el of scenery) el.style.transform = sc;
      }
      player.style.transform = `translateX(${(s.playerX / CAR.w) * 100}%) rotate(${s.tilt * 4}deg)`;
      const alive = new Set();
      for (const e of s.enemies) {
        alive.add(e.id);
        let el = els.get(e.id);
        if (!el) {
          el = document.createElement("div");
          el.className = `car car--enemy car--${e.color}`;
          el.innerHTML = CAR_HTML;
          el.style.left = `${e.x}%`;
          enemyLayer.appendChild(el);
          els.set(e.id, el);
        }
        el.style.transform = `translateY(${(e.y / CAR.h) * 100}%)`;
      }
      for (const [id, el] of els) {
        if (!alive.has(id)) {
          el.remove();
          els.delete(id);
        }
      }
    },
    destroy() {
      for (const el of els.values()) el.remove();
      els.clear();
    },
  };
}
