import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isSaved, money, newSeed } from "./common.js";
import { Frame, LineChart, Panel } from "./parts.jsx";
import { STOCKS, buy, createGame, equity, maxAffordable, sectorDrift, sell, shortExposure, shortSell, stockScore, tickDay, validate } from "./stockLogic.js";
import useUiGame from "./useUiGame.js";

const SPEED_MS = { slow: 3000, normal: 1500, fast: 600 };
const MANUAL_GAP_MS = 150;
const colors = ["#22d3ee", "#a78bfa", "#fbbf24", "#4ade80", "#f472b6", "#60a5fa", "#fb923c", "#e879f9"];

const Row = memo(function Row({ stock, price, prev, held, selected, onSelect }) {
  const change = prev ? price / prev - 1 : 0;
  return (
    <tr className={selected ? "is-selected" : undefined}>
      <td><button className="fin-rowbtn" aria-pressed={selected} onClick={() => onSelect(stock.sym)}>{stock.sym} <span className="fin-muted">{stock.sector}</span></button></td>
      <td>{price.toFixed(2)}</td>
      <td className={change >= 0 ? "fin-up" : "fin-down"}>{change >= 0 ? "+" : ""}{(change * 100).toFixed(1)}%</td>
      <td>{held || ""}</td>
    </tr>
  );
});

function StockGame({ settings, saved, paused, onScore, onSnapshot, onFinish }) {
  const { state: s, act } = useUiGame({
    init: () => (isSaved(saved, "stock", validate) ? saved : createGame({ settings, seed: newSeed() })),
    scoreOf: stockScore, levelOf: (x) => x.day, paused, onScore, onSnapshot, onFinish,
  });
  const [sym, setSym] = useState(STOCKS[0].sym);
  const [qty, setQty] = useState(10);
  // Speed is captured once at mount so a live settings change cannot alter the pace mid-run.
  const [interval] = useState(() => SPEED_MS[settings?.speed]);
  const lastManual = useRef(0);

  // Day timer: stops while paused, finished or when the player chose manual advance.
  useEffect(() => {
    if (!interval || paused || s.over) return undefined;
    const id = setInterval(() => act(tickDay), interval);
    return () => clearInterval(id);
  }, [interval, paused, s.over, act]);

  useEffect(() => {
    const onKey = (e) => {
      if (paused || e.target.closest?.("input, select, textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "n" || e.key === "N") {
        // Holding N must not fast-forward the market: ignore auto-repeat and enforce a minimum gap.
        const now = Date.now();
        if (!e.repeat && now - lastManual.current >= MANUAL_GAP_MS) {
          lastManual.current = now;
          act(tickDay);
        }
      }
      const i = STOCKS.findIndex((x) => x.sym === sym);
      if (e.key === "ArrowDown") { setSym(STOCKS[(i + 1) % STOCKS.length].sym); e.preventDefault(); }
      if (e.key === "ArrowUp") { setSym(STOCKS[(i + STOCKS.length - 1) % STOCKS.length].sym); e.preventDefault(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sym, paused, act]);

  const onSelect = useCallback((x) => setSym(x), []);
  const stock = STOCKS.find((x) => x.sym === sym);
  const held = s.pos[sym] ?? 0;
  const series = useMemo(() => [{ label: sym, color: colors[STOCKS.findIndex((x) => x.sym === sym)], points: s.hist[sym].slice(-60) }], [s.hist, sym]);
  const eq = equity(s);
  const gain = eq - s.startCash;
  const stats = [
    { label: "Day", value: `${s.day}/${s.days}` }, { label: "Cash", value: money(s.cash) }, { label: "Portfolio", value: money(eq) },
    { label: "Gain", value: `${gain >= 0 ? "+" : ""}${money(gain)}`, tone: gain >= 0 ? "ok" : "bad" }, { label: "Short exposure", value: money(shortExposure(s)) },
  ];
  const q = Math.max(0, Math.floor(qty) || 0);

  return (
    <Frame stats={stats} notice={s.notice}>
      <div className="fin-grid">
        <Panel title="Market">
          <table className="fin-table">
            <caption>Select a stock (arrow keys also work)</caption>
            <thead><tr><th scope="col">Symbol</th><th scope="col">Price</th><th scope="col">Day</th><th scope="col">Held</th></tr></thead>
            <tbody>
              {STOCKS.map((st) => {
                const h = s.hist[st.sym];
                return <Row key={st.sym} stock={st} price={s.prices[st.sym]} prev={h[h.length - 2]} held={s.pos[st.sym]} selected={st.sym === sym} onSelect={onSelect} />;
              })}
            </tbody>
          </table>
        </Panel>
        <Panel title={`${stock.name} (${sym})`}>
          <LineChart series={series} label={`${stock.name} price, last 60 days`} height={130} />
          <p className="fin-muted">Sector drift now: {(sectorDrift(s, stock.sector) * 100).toFixed(1)}% a day. Position: {held > 0 ? `${held} long` : held < 0 ? `${-held} short` : "none"}.</p>
          <div className="fin-row">
            <label htmlFor="stk-qty">Shares</label>
            <input id="stk-qty" className="fin-input" type="number" min="1" max="1000000" step="1" value={qty} onChange={(e) => setQty(Number(e.target.value))} />
            <button className="gx-btn" onClick={() => setQty(Math.max(1, maxAffordable(s, sym)))}>Max</button>
          </div>
          <div className="fin-row" style={{ marginTop: "0.4rem" }}>
            <button className="gx-btn gx-btn--primary" onClick={() => act(buy, sym, q)}>{held < 0 ? "Cover" : "Buy"}</button>
            <button className="gx-btn" onClick={() => act(sell, sym, q)}>Sell</button>
            <button className="gx-btn fin-btn-danger" onClick={() => act(shortSell, sym, q)}>Short</button>
          </div>
        </Panel>
        <Panel title="News">
          {s.news.length === 0 ? <p className="fin-muted">Quiet so far. Sector news moves prices for several days.</p> : (
            <ul className="fin-list" aria-live="polite">
              {s.news.slice(0, 5).map((n) => <li key={`${n.day}-${n.text}`}><span className={n.up ? "fin-up" : "fin-down"}>{n.up ? "▲" : "▼"}</span> Day {n.day}: {n.text}</li>)}
            </ul>
          )}
        </Panel>
      </div>
      <div className="fin-row">
        <button className="gx-btn gx-btn--primary" onClick={() => act(tickDay)} disabled={Boolean(s.over)} aria-keyshortcuts="n">Next day (N)</button>
        <span className="fin-muted">{interval ? `Auto-advancing every ${interval / 1000}s.` : "Manual mode: advance the day yourself."} Shorts need 50% margin; below 25% they are force-covered.</span>
      </div>
    </Frame>
  );
}

export default memo(StockGame);
