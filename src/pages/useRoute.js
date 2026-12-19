import { useCallback, useEffect, useState } from "react";

// Minimal hash router: "#/" dashboard, "#/profile", "#/play/<gameId>". Browser back/forward just work.
const parse = (hash) => {
  const m = /^#\/play\/([a-z0-9-]+)$/.exec(hash);
  if (m) return { name: "play", gameId: m[1] };
  if (hash === "#/profile") return { name: "profile" };
  return { name: "home" };
};

export default function useRoute() {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parse(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const go = useCallback((path) => {
    window.location.hash = path;
  }, []);
  return [route, go];
}
