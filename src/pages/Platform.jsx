import { useCallback, useEffect, useRef, useState } from "react";
import { setMasterSound } from "../platform/sound.js";
import { getUserPrefs, listCategories, listGames } from "../data/platformDb.js";
import GameLauncher from "../platform/GameLauncher.jsx";
import Dashboard from "./Dashboard.jsx";
import ProfilePage from "./ProfilePage.jsx";
import useRoute from "./useRoute.js";

const DEFAULT_PREFS = { sound: true, reducedMotion: false, touchControls: "auto" };

// Authenticated app shell: loads the catalog once, routes between dashboard / profile / game.
export default function Platform() {
  const [route, go] = useRoute();
  const [catalog, setCatalog] = useState({ games: [], categories: [], status: "loading", error: "" });
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);

  const load = useCallback(() => {
    setCatalog((c) => ({ ...c, status: c.games.length ? "ready" : "loading", error: "" }));
    Promise.all([listGames(), listCategories()]).then(
      ([games, categories]) => setCatalog({ games, categories, status: "ready", error: "" }),
      (e) => setCatalog((c) => ({ ...c, status: c.games.length ? "ready" : "error", error: e.message }))
    );
  }, []);

  useEffect(() => {
    getUserPrefs().then(setPrefs).catch(() => {});
  }, []);

  // Load on first render (any route) and refresh "recently played" / best scores whenever we come back home.
  const firstLoad = useRef(true);
  useEffect(() => {
    if (route.name === "home" || firstLoad.current) load();
    firstLoad.current = false;
  }, [route.name, load]);

  useEffect(() => {
    document.body.classList.add("gx-body");
    return () => document.body.classList.remove("gx-body");
  }, []);
  useEffect(() => {
    document.body.classList.toggle("gx-touch-on", prefs.touchControls === "on");
    document.body.classList.toggle("gx-touch-off", prefs.touchControls === "off");
    document.documentElement.toggleAttribute("data-reduce-motion", !!prefs.reducedMotion);
    setMasterSound(prefs.sound !== false);
  }, [prefs]);
  // Don't leak one user's display preferences into the login page or the next session.
  useEffect(
    () => () => {
      document.body.classList.remove("gx-touch-on", "gx-touch-off");
      document.documentElement.removeAttribute("data-reduce-motion");
      setMasterSound(true);
    },
    []
  );

  const play = useCallback((id) => go(`#/play/${id}`), [go]);

  if (route.name === "profile") return <ProfilePage prefs={prefs} onPrefs={setPrefs} onBack={() => go("#/")} />;

  if (route.name === "play") {
    const game = catalog.games.find((g) => g.id === route.gameId);
    if (!game) {
      if (catalog.status === "loading") return <p className="gx-center" role="status">Loading…</p>;
      return (
        <div className="gx-center">
          <p>That game does not exist.</p>
          <button className="gx-btn" onClick={() => go("#/")}>Back to games</button>
        </div>
      );
    }
    return <GameLauncher key={game.id} game={game} onExit={() => go("#/")} />;
  }

  return <Dashboard {...catalog} onPlay={play} onProfile={() => go("#/profile")} onRetry={load} />;
}
