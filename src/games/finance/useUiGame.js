import { useCallback, useEffect, useRef, useState } from "react";

// Glue between a pure game state machine and the shell contract: keeps one state object, reports score changes,
// exposes a snapshot getter and calls onFinish exactly once when state.over is set (deferred while paused).
export default function useUiGame({ init, scoreOf, levelOf, paused = false, onScore, onSnapshot, onFinish }) {
  const [state, setState] = useState(init);
  const stateRef = useRef(state);
  stateRef.current = state;
  const cb = useRef({ onScore, onSnapshot, onFinish, scoreOf, levelOf });
  cb.current = { onScore, onSnapshot, onFinish, scoreOf, levelOf };
  const lastScore = useRef(null);
  const finished = useRef(false);

  useEffect(() => {
    cb.current.onSnapshot?.(() => (stateRef.current.over ? null : stateRef.current));
  }, []);

  useEffect(() => {
    const score = cb.current.scoreOf(state);
    if (score !== lastScore.current) {
      lastScore.current = score;
      cb.current.onScore?.(score);
    }
  }, [state]);

  // The shell only accepts onFinish while running, so hold the call while paused and send it on resume.
  useEffect(() => {
    if (!state.over || finished.current || paused) return;
    finished.current = true;
    cb.current.onFinish({ score: cb.current.scoreOf(state), completed: Boolean(state.over.completed), summary: state.over.summary, level: cb.current.levelOf?.(state) ?? 1 });
  }, [state, paused]);

  const act = useCallback((fn, ...args) => setState((s) => fn(s, ...args)), []);
  return { state, act };
}
