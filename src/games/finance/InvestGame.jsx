import { memo, useMemo, useState } from "react";
import { ASSETS, REGIMES, TRADE_COST, advanceYear, createGame, investScore, setAllocation, sharpe, turnover, weightSum, validate } from "./investLogic.js";
import { isSaved, money, newSeed, pct } from "./common.js";
import { Frame, LineChart, Panel, Slider } from "./parts.jsx";
import useUiGame from "./useUiGame.js";

function InvestGame({ settings, saved, paused, onScore, onSnapshot, onFinish }) {
  const { state: s, act } = useUiGame({
    init: () => (isSaved(saved, "invest", validate) ? saved : createGame({ settings, seed: newSeed() })),
    scoreOf: investScore, levelOf: (x) => x.year + 1, paused, onScore, onSnapshot, onFinish,
  });
  const [draft, setDraft] = useState(() => ({ ...s.weights }));
  const total = weightSum(draft);
  const change = (key, value) => setDraft((d) => ({ ...d, [key]: value }));
  const balance = (key) => setDraft((d) => ({ ...d, [key]: Math.max(0, Math.min(100, d[key] + 100 - weightSum(d))) }));
  const apply = () => act(setAllocation, draft);
  const run = () => {
    if (total !== 100) return act(setAllocation, draft);
    act((state) => advanceYear(setAllocation(state, draft)));
    return undefined;
  };
  const cost = useMemo(() => (total === 100 ? turnover({ ...s, weights: draft }) * TRADE_COST * s.wealth : 0), [s, draft, total]);
  const series = useMemo(() => [
    { label: "You", color: "#22d3ee", points: [s.startWealth, ...s.history.map((h) => h.wealth)] },
    { label: "60/40 benchmark", color: "#fbbf24", points: [s.startWealth, ...s.history.map((h) => h.bench)] },
  ], [s.history, s.startWealth]);
  const last = s.history[s.history.length - 1];
  const stats = [
    { label: "Year", value: `${Math.min(s.year + 1, s.years)}/${s.years}` }, { label: "Wealth", value: money(s.wealth) }, { label: "Benchmark", value: money(s.bench) },
    { label: "Vs benchmark", value: pct(s.wealth / s.bench - 1), tone: s.wealth >= s.bench ? "ok" : "bad" }, { label: "Sharpe", value: sharpe(s).toFixed(2) },
  ];
  return (
    <Frame stats={stats} notice={s.notice}>
      <div className="fin-grid">
        <Panel title="Economy">
          <p>Last year: <strong>{last ? REGIMES[last.regime].label : "none yet"}</strong>{last && ` (you ${pct(last.ret)}, benchmark ${pct(last.benchRet)})`}</p>
          <p>Outlook for this year: <strong>{REGIMES[s.forecast].label}</strong> <span className="fin-muted">(forecasts are sometimes wrong)</span></p>
          <p className="fin-muted">Boom favours stocks and crypto; recession favours bonds and savings; inflation hurts bonds. Each year you add {money(s.contribution)}.</p>
        </Panel>
        <Panel title={`Allocation (${total}% of 100%)`}>
          {ASSETS.map((a) => (
            <div key={a.key} className="fin-row">
              <div style={{ flex: 1 }}><Slider id={`inv-${a.key}`} label={a.label} value={draft[a.key]} min={0} max={100} step={5} onChange={(v) => change(a.key, v)} format={(v) => `${v}%`} /></div>
              <button className="gx-btn" onClick={() => balance(a.key)} aria-label={`Put the remainder into ${a.label}`} title="Make the total 100%">=</button>
            </div>
          ))}
          <p className={total === 100 ? "fin-muted" : "fin-down"}>{total === 100 ? `Rebalancing cost this year: ${money(cost)}` : `Total must be 100% (${total > 100 ? "over by " : "short by "}${Math.abs(100 - total)}%).`}</p>
        </Panel>
        <Panel title="Wealth vs benchmark"><LineChart series={series} label="Wealth by year" height={130} /></Panel>
      </div>
      <div className="fin-row">
        <button className="gx-btn gx-btn--primary" onClick={run} disabled={Boolean(s.over)}>Run year {Math.min(s.year + 1, s.years)}</button>
        <button className="gx-btn" onClick={apply}>Save allocation</button>
      </div>
      {s.history.length > 0 && (
        <Panel title="History">
          <table className="fin-table">
            <thead><tr><th scope="col">Year</th><th scope="col">Regime</th><th scope="col">Return</th><th scope="col">Bench</th><th scope="col">Costs</th><th scope="col">Wealth</th></tr></thead>
            <tbody>{s.history.slice(-6).map((h) => <tr key={h.year}><td>{h.year}</td><td>{REGIMES[h.regime].label}</td><td className={h.ret >= 0 ? "fin-up" : "fin-down"}>{pct(h.ret)}</td><td>{pct(h.benchRet)}</td><td>{money(h.cost)}</td><td>{money(h.wealth)}</td></tr>)}</tbody>
          </table>
        </Panel>
      )}
    </Frame>
  );
}

export default memo(InvestGame);
