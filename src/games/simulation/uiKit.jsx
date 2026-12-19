import { memo, useCallback, useEffect, useRef } from "react";
import "./simulation.css";

// The shell turns many keys (Enter, Space, WASD...) into canvas controls and swallows them. UI games keep their keys:
// everything typed inside the game stays here except Escape / P, which still pause the run.
export function KeyGuard({ className, children, label }) {
  const onKeyDown = useCallback((e) => {
    if (e.key === "Escape" || ((e.key === "p" || e.key === "P") && !e.target.closest?.("input, select, textarea"))) return;
    e.stopPropagation();
  }, []);
  return (
    <div className={className} onKeyDown={onKeyDown} role="group" aria-label={label}>
      {children}
    </div>
  );
}

// Registers the snapshot provider once, reports the score when it changes and calls onFinish exactly once.
export function useUiGame({ state, score, over, onSnapshot, onScore, onFinish, level }) {
  const stateRef = useRef(state);
  stateRef.current = state;
  const cb = useRef({ onSnapshot, onScore, onFinish });
  cb.current = { onSnapshot, onScore, onFinish };
  const finished = useRef(false);
  useEffect(() => {
    cb.current.onSnapshot?.(() => stateRef.current);
  }, []);
  useEffect(() => {
    cb.current.onScore?.(score);
  }, [score]);
  useEffect(() => {
    if (!over || finished.current) return;
    finished.current = true;
    cb.current.onFinish({ score, completed: !!over.completed, summary: over.summary, level });
  }, [over, score, level]);
}

export const Meter = memo(function Meter({ value, max, label }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="sim__bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      <i style={{ width: `${pct}%` }} />
    </div>
  );
});

export const Stepper = memo(function Stepper({ label, value, onMinus, onPlus, minusDisabled, plusDisabled }) {
  return (
    <span className="sim__step">
      <button type="button" className="gx-btn" onClick={onMinus} disabled={minusDisabled} aria-label={`Decrease ${label}`}>−</button>
      <output aria-label={label}>{value}</output>
      <button type="button" className="gx-btn" onClick={onPlus} disabled={plusDisabled} aria-label={`Increase ${label}`}>+</button>
    </span>
  );
});
