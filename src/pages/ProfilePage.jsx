import "../platform/shell.css";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { getAchievements, getHistory, getStats, patchUserPrefs } from "../data/platformDb.js";
import "./dashboard.css";

const fmtTime = (sec) => (sec >= 3600 ? `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m` : `${Math.floor(sec / 60)}m ${sec % 60}s`);
const fmtDate = (ms) => new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

// Runs an API loader once and exposes { data, error, loading }.
function useLoad(loader, deps) {
  const [state, setState] = useState({ data: null, error: "", loading: true });
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    loader().then(
      (data) => !cancelled && setState({ data, error: "", loading: false }),
      (e) => !cancelled && setState({ data: null, error: e.message, loading: false })
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

function Overview() {
  const { data, error, loading } = useLoad(getStats, []);
  if (loading) return <p role="status">Loading statistics…</p>;
  if (error) return <p className="gx-error" role="alert">{error}</p>;
  const t = data.totals;
  return (
    <>
      <div className="profile__tiles">
        <div className="tile"><span>Games played</span><strong>{t.gamesPlayed}</strong></div>
        <div className="tile"><span>Time played</span><strong>{fmtTime(t.totalSeconds)}</strong></div>
        <div className="tile"><span>Different games</span><strong>{t.distinctGames}</strong></div>
        <div className="tile"><span>Achievements</span><strong>{t.achievementsUnlocked}</strong></div>
        <div className="tile"><span>Reward points</span><strong>{t.points}</strong></div>
      </div>
      <h2>Highest scores</h2>
      {data.highestScores.length === 0 ? <p className="gx-muted">Play a game to set your first score.</p> : (
        <table className="table">
          <thead><tr><th>Game</th><th>Best</th><th>Played</th><th>Time</th></tr></thead>
          <tbody>{data.highestScores.map((g) => (
            <tr key={g.gameId}><td>{g.title}</td><td>{g.highScore.toLocaleString()}</td><td>{g.gamesPlayed}</td><td>{fmtTime(g.totalSeconds)}</td></tr>
          ))}</tbody>
        </table>
      )}
    </>
  );
}

function History() {
  const [offset, setOffset] = useState(0);
  const limit = 15;
  const { data, error, loading } = useLoad(() => getHistory({ limit, offset }), [offset]);
  return (
    <>
      {error && <p className="gx-error" role="alert">{error}</p>}
      {loading && !data && <p role="status">Loading history…</p>}
      {data && (data.items.length === 0 ? <p className="gx-muted">No games played yet.</p> : (
        <table className="table">
          <thead><tr><th>Game</th><th>Score</th><th>Result</th><th>Duration</th><th>Played</th></tr></thead>
          <tbody>{data.items.map((r) => (
            <tr key={r.id}>
              <td>{r.title}</td><td>{r.score.toLocaleString()}</td>
              <td>{r.completed === null ? "–" : r.completed ? "Completed" : "Not completed"}</td>
              <td>{r.durationSec == null ? "–" : fmtTime(r.durationSec)}</td>
              <td>{fmtDate(r.endedAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      ))}
      {data && data.total > limit && (
        <div className="gx-row">
          <button className="gx-btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>Newer</button>
          <button className="gx-btn" disabled={offset + limit >= data.total} onClick={() => setOffset(offset + limit)}>Older</button>
        </div>
      )}
    </>
  );
}

function Achievements() {
  const { data, error, loading } = useLoad(() => getAchievements(), []);
  if (loading) return <p role="status">Loading achievements…</p>;
  if (error) return <p className="gx-error" role="alert">{error}</p>;
  const done = data.items.filter((a) => a.unlockedAt).length;
  return (
    <>
      <p className="gx-muted">{done} of {data.items.length} unlocked · {data.points} reward points</p>
      <ul className="ach">
        {data.items.map((a) => (
          <li key={a.id} className={a.unlockedAt ? "done" : ""}>
            <span className="ach__icon" aria-hidden="true">{a.icon}</span>
            <div><strong>{a.title}</strong> <small>+{a.points}</small><p>{a.description}</p>{a.unlockedAt && <p>Unlocked {fmtDate(a.unlockedAt)}</p>}</div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Settings({ prefs, onPrefs }) {
  const { user, rename } = useAuth();
  const [name, setName] = useState(user.name);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const saveName = async (e) => {
    e.preventDefault();
    setMsg(""); setErr("");
    try {
      await rename(name.trim());
      setMsg("Name updated.");
    } catch (e2) {
      setErr(e2.message);
    }
  };
  const setPref = async (patch) => {
    setErr("");
    onPrefs((p) => ({ ...p, ...patch }));
    try {
      await patchUserPrefs(patch);
    } catch (e2) {
      setErr(e2.message);
    }
  };
  return (
    <div className="form">
      <form className="form" onSubmit={saveName}>
        <label>Display name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required /></label>
        <button className="gx-btn" type="submit" disabled={!name.trim() || name.trim() === user.name}>Save name</button>
      </form>
      <label className="check"><input type="checkbox" checked={!!prefs.sound} onChange={(e) => setPref({ sound: e.target.checked })} /> Game sound effects</label>
      <label className="check"><input type="checkbox" checked={!!prefs.reducedMotion} onChange={(e) => setPref({ reducedMotion: e.target.checked })} /> Reduce motion</label>
      <label>On-screen touch controls
        <select value={prefs.touchControls} onChange={(e) => setPref({ touchControls: e.target.value })}>
          <option value="auto">Automatic (touch devices)</option><option value="on">Always show</option><option value="off">Never show</option>
        </select>
      </label>
      {msg && <p className="notice" role="status">{msg}</p>}
      {err && <p className="gx-error" role="alert">{err}</p>}
    </div>
  );
}

const TABS = [["overview", "Overview"], ["history", "History"], ["achievements", "Achievements"], ["settings", "Settings"]];

export default function ProfilePage({ prefs, onPrefs, onBack }) {
  const { user } = useAuth();
  const [tab, setTab] = useState("overview");
  const select = useCallback((id) => setTab(id), []);
  return (
    <main className="profile">
      <header className="profile__head">
        <div><h1>{user.name}</h1><p className="gx-muted">{user.email}</p></div>
        <button className="gx-btn" onClick={onBack}>← Games</button>
      </header>
      <div className="profile__tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" className="gx-chip" aria-selected={tab === id} aria-pressed={tab === id} onClick={() => select(id)}>{label}</button>
        ))}
      </div>
      {tab === "overview" && <Overview />}
      {tab === "history" && <History />}
      {tab === "achievements" && <Achievements />}
      {tab === "settings" && <Settings prefs={prefs} onPrefs={onPrefs} />}
    </main>
  );
}
