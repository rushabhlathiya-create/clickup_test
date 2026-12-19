import { memo } from "react";

const BUTTONS = [
  ["left", "◀", "Steer left"],
  ["down", "▼", "Slow down"],
  ["up", "▲", "Speed up"],
  ["right", "▶", "Steer right"],
];

// On-screen controls for touch devices; they feed the same input state as the keyboard.
function TouchControls({ setKey }) {
  return (
    <div className="touch" role="group" aria-label="On-screen controls">
      {BUTTONS.map(([name, label, aria]) => {
        const press = (e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setKey(name, true);
        };
        const release = () => setKey(name, false);
        return (
          <button
            key={name}
            type="button"
            className={`touch__btn touch__btn--${name}`}
            aria-label={aria}
            onPointerDown={press}
            onPointerUp={release}
            onPointerCancel={release}
            onLostPointerCapture={release}
            onContextMenu={(e) => e.preventDefault()}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export default memo(TouchControls);
