import { memo, useMemo, useState } from "react";
import { CARDS, LIFESTYLES, PREMIUM, cardDebt, choose, createGame, debtTotal, emergencyMonths, endQuarter, lifeScore, netWorth, quarterlyExpenses, resilience, setLifestyle, setPlan, toggleInsurance, transfer, validate } from "./lifeLogic.js";
import { isSaved, money, newSeed } from "./common.js";
import { Frame, LineChart, Meter, Panel, Slider } from "./parts.jsx";
import useUiGame from "./useUiGame.js";

function LifeGame({ settings, saved, paused, onScore, onSnapshot, onFinish }) {
  const { state: s, act } = useUiGame({
    init: () => (isSaved(saved, "life", validate) ? saved : createGame({ settings, seed: newSeed() })),
    scoreOf: lifeScore, levelOf: (x) => x.quarter, paused, onScore, onSnapshot, onFinish,
  });
  const [amount, setAmount] = useState(500);
  const worth = netWorth(s);
  const series = useMemo(() => [{ label: "Net worth", color: "#4ade80", points: [-13000, ...s.history.map((h) => h.netWorth)] }], [s.history]);
  const card = s.pending ? CARDS[s.pending] : null;
  const stats = [
    { label: "Quarter", value: `${s.quarter}/${s.quarters}` }, { label: "Cash", value: money(s.cash) }, { label: "Emergency", value: money(s.emergency) },
    { label: "Invested", value: `${money(s.invest)} / ${money(s.fiTarget)}`, tone: s.invest >= s.fiTarget ? "ok" : undefined }, { label: "Debt", value: money(debtTotal(s)), tone: cardDebt(s) > 0 ? "bad" : undefined },
    { label: "Net worth", value: money(worth), tone: worth >= 0 ? "ok" : "bad" }, { label: "Wellbeing", value: s.wellbeing },
  ];
  const plan = s.plan;
  const rest = 100 - plan.emergency - plan.invest - plan.debt;
  const move = (to) => act(transfer, "cash", to, amount);

  return (
    <Frame stats={stats} notice={s.notice} banner={s.eventText || null}>
      {card && (
        <Panel title={`Decision: ${card.title}`} className="fin-choice">
          <p>{card.text}</p>
          {card.options.map((o, i) => <button key={o.label} className="gx-btn" onClick={() => act(choose, i)}>{o.label}</button>)}
        </Panel>
      )}
      <div className="fin-grid">
        <Panel title="Lifestyle and insurance">
          <div className="fin-row" role="group" aria-label="Lifestyle">
            {Object.entries(LIFESTYLES).map(([k, v]) => <button key={k} className="gx-btn" aria-pressed={s.lifestyle === k} onClick={() => act(setLifestyle, k)}>{v.label}</button>)}
          </div>
          <p className="fin-muted">Living costs {money(quarterlyExpenses(s))} a quarter. Lavish living keeps you happier but slows saving.</p>
          <div className="fin-row">
            <label><input type="checkbox" checked={s.insurance.health} onChange={() => act(toggleInsurance, "health")} /> Health insurance ({money(PREMIUM.health)}/q)</label>
            <label><input type="checkbox" checked={s.insurance.income} onChange={() => act(toggleInsurance, "income")} /> Income protection ({money(PREMIUM.income)}/q)</label>
          </div>
        </Panel>
        <Panel title="Surplus plan (applied each quarter)">
          <Slider id="life-em" label="Emergency fund" value={plan.emergency} min={0} max={100} step={5} onChange={(v) => act(setPlan, { ...plan, emergency: v })} format={(v) => `${v}%`} />
          <Slider id="life-inv" label="Invest" value={plan.invest} min={0} max={100} step={5} onChange={(v) => act(setPlan, { ...plan, invest: v })} format={(v) => `${v}%`} />
          <Slider id="life-debt" label="Extra debt payment" value={plan.debt} min={0} max={100} step={5} onChange={(v) => act(setPlan, { ...plan, debt: v })} format={(v) => `${v}%`} />
          <p className="fin-muted">{rest}% of any surplus stays as spending cash. Investments average 7% a year but swing and can crash.</p>
        </Panel>
        <Panel title="Move cash now">
          <div className="fin-row">
            <label htmlFor="life-amt">Amount</label>
            <input id="life-amt" className="fin-input" type="number" min="100" step="100" value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          </div>
          <div className="fin-row" style={{ marginTop: "0.4rem" }}>
            <button className="gx-btn" onClick={() => move("emergency")}>To emergency</button>
            <button className="gx-btn" onClick={() => move("invest")}>To invest</button>
            {s.debts.map((d) => <button key={d.id} className="gx-btn" onClick={() => move(d.id)}>Pay {d.name} ({money(d.balance)} at {Math.round(d.rate * 100)}%)</button>)}
          </div>
          <div className="fin-row" style={{ marginTop: "0.4rem" }}>
            <button className="gx-btn" onClick={() => act(transfer, "emergency", "cash", amount)}>Emergency to cash</button>
            <button className="gx-btn" onClick={() => act(transfer, "invest", "cash", amount)}>Sell investments</button>
          </div>
        </Panel>
        <Panel title="Resilience">
          <Meter label="Resilience" value={resilience(s)} max={100} tone="info" />
          <p className="fin-muted">Emergency fund covers {emergencyMonths(s).toFixed(1)} months. Aim for 6, insure against shocks and avoid credit card debt (20%).</p>
          <LineChart series={series} label="Net worth by quarter" height={90} />
        </Panel>
      </div>
      <div className="fin-row">
        <button className="gx-btn gx-btn--primary" disabled={Boolean(s.over) || Boolean(card)} onClick={() => act(endQuarter)}>Live quarter {s.quarter}</button>
        <span className="fin-muted">{card ? "Decide first." : `Goal: ${money(s.fiTarget)} invested with no credit card debt.`}</span>
      </div>
    </Frame>
  );
}

export default memo(LifeGame);
