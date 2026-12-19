import { useCallback, useEffect, useRef, useState } from "react";
import { clearProgress, getGameData, saveProgress, savePrefs } from "../data/gameDb.js";
import { finishSession, startSession } from "../data/platformDb.js";

const AUTOSAVE_MS = 15_000;
const START_RETRY_MS = [0, 800, 2500, 6000, 12000];

// Session start is best effort and retried on network/server errors; null means scores cannot be saved.
async function startWithRetry(gameId, resume, startedAgoSeconds) {
  for (const wait of START_RETRY_MS) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      return await startSession(gameId, resume, startedAgoSeconds);
    } catch (e) {
      if (e.status && e.status < 500) return null;
    }
  }
  return null;
}

// Common lifecycle for every catalog game: load saved data -> start -> pause/resume -> restart -> finish/exit.
// The game itself (canvas module or UI component) only reports score + result; everything else lives here.
export default function useGameSession(gameId, config) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [status, setStatus] = useState("loading"); // loading | idle | running | paused | over
  const [run, setRun] = useState({ key: 0, saved: null });
  const [result, setResult] = useState(null);
  const [saveState, setSaveState] = useState("idle"); // idle | saving | saved | error
  const [settings, setSettings] = useState({});

  const sessionRef = useRef(null); // Promise<{sessionId}|null>
  const activeMsRef = useRef(0);
  const resumedAtRef = useRef(0);
  const snapshotRef = useRef(null); // set by the running game: () => plain JSON | null
  const statusRef = useRef("loading");
  const pendingFinish = useRef(null);
  const runStartRef = useRef({ at: 0, resume: false }); // wall-clock start of the run, for a late session
  const setStatusBoth = (s) => {
    statusRef.current = s;
    setStatus(s);
  };

  useEffect(() => {
    let cancelled = false;
    getGameData(gameId)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setSettings({ ...Object.fromEntries((config.settings ?? []).map((s) => [s.key, s.default])), ...d.prefs });
        setStatusBoth("idle");
      })
      .catch((e) => {
        if (cancelled) return;
        setLoadError(e.message);
        setSettings(Object.fromEntries((config.settings ?? []).map((s) => [s.key, s.default])));
        setData({ highScore: 0, gamesPlayed: 0, totalSeconds: 0, progress: null, prefs: {} });
        setStatusBoth("idle");
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, config.settings]);

  const activeSeconds = useCallback(() => {
    const live = statusRef.current === "running" ? performance.now() - resumedAtRef.current : 0;
    return Math.round((activeMsRef.current + live) / 1000);
  }, []);

  const persistProgress = useCallback(
    (opts) => {
      const state = snapshotRef.current?.();
      if (state && statusRef.current !== "over") return saveProgress(gameId, state, { ...opts, playedSeconds: activeSeconds() }).catch(() => {});
      return Promise.resolve();
    },
    [gameId, activeSeconds]
  );

  const begin = useCallback(
    (saved, carriedSeconds = 0) => {
      // A continued run keeps the play time already spent in it (also credited server-side).
      activeMsRef.current = carriedSeconds * 1000;
      resumedAtRef.current = performance.now();
      snapshotRef.current = null;
      pendingFinish.current = null;
      runStartRef.current = { at: Date.now(), resume: !!saved };
      setResult(null);
      setSaveState("idle");
      setRun((r) => ({ key: r.key + 1, saved }));
      setStatusBoth("running");
      // Session start is best effort: a failure only disables score saving, not play.
      sessionRef.current = startWithRetry(gameId, !!saved);
    },
    [gameId]
  );

  const start = useCallback(() => {
    // A fresh start discards any previously saved run of this game.
    if (data?.progress) {
      clearProgress(gameId).catch(() => {});
      setData((d) => ({ ...d, progress: null }));
    }
    begin(null);
  }, [begin, data, gameId]);

  const continueSaved = useCallback(() => begin(data?.progress ?? null, data?.progressSeconds ?? 0), [begin, data]);

  const pause = useCallback(() => {
    if (statusRef.current !== "running") return;
    activeMsRef.current += performance.now() - resumedAtRef.current;
    setStatusBoth("paused");
    persistProgress();
  }, [persistProgress]);

  const resume = useCallback(() => {
    if (statusRef.current !== "paused") return;
    resumedAtRef.current = performance.now();
    setStatusBoth("running");
  }, []);

  const submit = useCallback(
    async (res) => {
      setSaveState("saving");
      let session = await sessionRef.current;
      if (!session) {
        // The session could not be created at the start (offline/server error): create it now, telling the
        // server how long ago the run actually began (measured here, bounded server-side).
        const { at, resume } = runStartRef.current;
        session = await startWithRetry(gameId, resume, Math.max(0, Math.round((Date.now() - at) / 1000)));
        sessionRef.current = Promise.resolve(session);
      }
      if (!session) return setSaveState("error");
      try {
        const out = await finishSession(gameId, session.sessionId, {
          score: Math.max(0, Math.round(res.score)),
          level: res.level ?? 1,
          completed: !!res.completed,
          activeSeconds: res.activeSeconds,
        });
        setData(out.data);
        setResult((r) => ({ ...r, ...res, server: out }));
        setSaveState("saved");
      } catch (e) {
        setResult((r) => ({ ...r, saveError: e.message }));
        setSaveState("error");
      }
    },
    [gameId]
  );

  // Called by the game when the run ends.
  const finish = useCallback(
    (res) => {
      if (statusRef.current !== "running") return;
      const full = { ...res, score: res.score ?? 0, activeSeconds: Math.min(activeSeconds(), 6 * 3600) };
      activeMsRef.current += performance.now() - resumedAtRef.current;
      setStatusBoth("over");
      setResult(full);
      pendingFinish.current = full;
      submit(full);
    },
    [submit, activeSeconds]
  );

  const retrySave = useCallback(() => pendingFinish.current && submit(pendingFinish.current), [submit]);

  const restart = useCallback(() => {
    clearProgress(gameId).catch(() => {});
    setData((d) => d && { ...d, progress: null });
    begin(null);
  }, [begin, gameId]);

  const updateSetting = useCallback(
    (key, value) => {
      setSettings((s) => ({ ...s, [key]: value }));
      savePrefs(gameId, { [key]: value }).catch(() => {});
    },
    [gameId]
  );

  // Autosave while running; save when the tab is hidden.
  useEffect(() => {
    if (status !== "running") return;
    const id = setInterval(() => persistProgress(), AUTOSAVE_MS);
    const onHide = () => document.hidden && persistProgress({ keepalive: true });
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [status, persistProgress]);

  // Auto-pause when the tab loses focus.
  useEffect(() => {
    const onHide = () => document.hidden && pause();
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [pause]);

  const exit = useCallback(
    async (onExit) => {
      if (statusRef.current === "running" || statusRef.current === "paused") {
        if (statusRef.current === "running") activeMsRef.current += performance.now() - resumedAtRef.current;
        statusRef.current = "paused";
        await persistProgress();
      }
      onExit();
    },
    [persistProgress]
  );

  return { data, loadError, status, run, result, saveState, settings, snapshotRef, start, continueSaved, pause, resume, restart, finish, retrySave, updateSetting, exit };
}
