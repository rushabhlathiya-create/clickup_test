import { memo, useEffect, useRef } from "react";
import { CAR_HTML } from "./CarMarkup.js";
import { createState } from "./engine.js";
import { MARK_PERIOD, SCENERY_PERIOD, createRenderer } from "./renderer.js";

// Deterministic scenery: [x% within the grass strip, y within one pattern tile, kind]
const TILE = [
  [30, 4, "tree"], [65, 17, "bush"], [25, 28, "tree"], [60, 40, "tree"],
];
const SIDES = ["left", "right"];

function Scenery({ side, layerRef }) {
  const total = 100 + SCENERY_PERIOD;
  const items = [];
  for (let k = 0; k < 3; k++) {
    TILE.forEach(([x, y, kind], i) => {
      const mirrored = side === "right" ? 100 - x : x;
      items.push(
        <span
          key={`${k}-${i}`}
          className={`prop prop--${kind}`}
          style={{ left: `${mirrored}%`, top: `${((y + k * SCENERY_PERIOD) / total) * 100}%` }}
        />
      );
    });
  }
  return (
    <div className={`grass grass--${side}`} aria-hidden="true">
      <div className="scroll" style={{ "--p": SCENERY_PERIOD }} ref={layerRef}>
        {items}
      </div>
    </div>
  );
}

// Static markup only; the game loop moves things around via the renderer (no React re-renders).
function Stage({ rendererRef, children }) {
  const marks = useRef(null);
  const sceneryL = useRef(null);
  const sceneryR = useRef(null);
  const player = useRef(null);
  const enemyLayer = useRef(null);

  useEffect(() => {
    const r = createRenderer({
      marks: marks.current,
      scenery: [sceneryL.current, sceneryR.current],
      player: player.current,
      enemyLayer: enemyLayer.current,
    });
    r.render(createState());
    rendererRef.current = r;
    return () => {
      r.destroy();
      rendererRef.current = null;
    };
  }, [rendererRef]);

  return (
    <div className="stage">
      <Scenery side="left" layerRef={sceneryL} />
      <Scenery side="right" layerRef={sceneryR} />
      <div className="road" aria-hidden="true">
        <div className="scroll marks" style={{ "--p": MARK_PERIOD }} ref={marks}>
          {[1, 2, 3].map((n) => (
            <i key={n} className="dash" style={{ left: `${n * 25}%` }} />
          ))}
        </div>
      </div>
      <div className="enemies" ref={enemyLayer} aria-hidden="true" />
      <div
        className="car car--player"
        ref={player}
        style={{ left: 0 }}
        dangerouslySetInnerHTML={{ __html: CAR_HTML }}
        aria-hidden="true"
      />
      {children}
    </div>
  );
}

export default memo(Stage);
