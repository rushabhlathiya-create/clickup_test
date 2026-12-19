import { memo, useMemo, useState } from "react";
import { CREDIT_LIMIT, HIRE_FEE, MAX_MARKETING, MAX_STAFF, WAREHOUSE, borrow, businessScore, capacity, createGame, endMonth, expectedDemand, fire, fixedCosts, hire, netWorth, orderStock, repay, setMarketing, setPrice, unitCost, validate } from "./businessLogic.js";
import { isSaved, money, newSeed } from "./common.js";
import { Frame, LineChart, Panel, Slider } from "./parts.jsx";
import useUiGame from "./useUiGame.js";

const Ledger = memo(function Ledger({ history }) {
  const rows = history.slice(-6);
  return (
    <Panel title="Profit & loss and cash flow">
      {rows.length === 0 ? <p className="fin-muted">Close your first month to see the statements.</p> : (
        <table className="fin-table">
          <caption>Last {rows.length} months</caption>
          <thead><tr><th scope="col">Mo</th><th scope="col">Sold</th><th scope="col">Revenue</th><th scope="col">COGS</th><th scope="col">Opex</th><th scope="col">Interest</th><th scope="col">Net income</th><th scope="col">Stock bought</th><th scope="col">Cash</th></tr></thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.month}><td>{h.month}</td><td>{h.sold}</td><td>{money(h.revenue)}</td><td>{money(h.cogs)}</td><td>{money(h.opex)}</td><td>{money(h.interest)}</td><td className={h.netIncome >= 0 ? "fin-up" : "fin-down"}>{money(h.netIncome)}</td><td>{money(h.purchases)}</td><td>{money(h.cash)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
});

function BusinessGame({ settings, saved, paused, onScore, onSnapshot, onFinish }) {
  const { state: s, act } = useUiGame({
    init: () => (isSaved(saved, "business", validate) ? saved : createGame({ settings, seed: newSeed() })),
    scoreOf: businessScore, levelOf: (x) => x.month, paused, onScore, onSnapshot, onFinish,
  });
  const [qty, setQty] = useState(100);
  const [amount, setAmount] = useState(1000);
  const demand = Math.round(expectedDemand(s));
  const cap = capacity(s);
  const worth = netWorth(s);
  const series = useMemo(() => [{ label: "Net worth", color: "#22d3ee", points: [s.startCash, ...s.history.map((h) => h.netWorth)] }], [s.history, s.startCash]);
  const stats = [
    { label: "Month", value: `${s.month}/${s.months}` }, { label: "Cash", value: money(s.cash), tone: s.cash < fixedCosts(s) ? "bad" : undefined },
    { label: "Stock", value: `${s.inventory} units` }, { label: "Debt", value: money(s.debt) },
    { label: "Net worth", value: money(worth), tone: worth >= s.startCash ? "ok" : "bad" }, { label: "Goal", value: `+${money(s.goalGain)}` },
  ];

  return (
    <Frame stats={stats} notice={s.notice} banner={s.event ? `${s.event.text} (${s.event.monthsLeft > 0 ? `${s.event.monthsLeft} more months` : "one-off"})` : null}>
      <div className="fin-grid">
        <Panel title="Pricing and marketing">
          <Slider id="biz-price" label="Unit price" value={s.price} min={8} max={45} onChange={(v) => act(setPrice, v)} format={(v) => `$${v}`} />
          <Slider id="biz-mkt" label="Marketing" value={s.marketing} min={0} max={MAX_MARKETING} step={100} onChange={(v) => act(setMarketing, v)} format={(v) => `$${v}`} />
          <p className="fin-muted">Expected demand: about {demand} units. Capacity {cap} units. Reputation {s.reputation.toFixed(2)}.</p>
        </Panel>
        <Panel title="Inventory">
          <p className="fin-muted">Supplier price ${unitCost(s)} per unit. Warehouse {s.inventory}/{WAREHOUSE}. Holding costs $0.40 per unit a month.</p>
          <div className="fin-row">
            <label htmlFor="biz-qty">Units</label>
            <input id="biz-qty" className="fin-input" type="number" min="1" max={WAREHOUSE} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
            <button className="gx-btn" onClick={() => act(orderStock, qty)}>Order ({money(qty * unitCost(s))})</button>
            <button className="gx-btn" onClick={() => setQty(Math.max(1, Math.min(demand, cap) - s.inventory))}>Fill to demand</button>
          </div>
        </Panel>
        <Panel title="Staff">
          <p className="fin-muted">{s.staff} employee(s), $800 salary each, +130 units capacity. Hiring fee {money(HIRE_FEE)}.</p>
          <div className="fin-row">
            <button className="gx-btn" disabled={s.staff >= MAX_STAFF} onClick={() => act(hire)}>Hire</button>
            <button className="gx-btn" disabled={s.staff === 0} onClick={() => act(fire)}>Let go</button>
          </div>
        </Panel>
        <Panel title="Credit line (1.5% a month)">
          <div className="fin-row">
            <label htmlFor="biz-loan">Amount</label>
            <input id="biz-loan" className="fin-input" type="number" min="100" step="100" value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
            <button className="gx-btn" onClick={() => act(borrow, amount)}>Borrow</button>
            <button className="gx-btn" onClick={() => act(repay, amount)}>Repay</button>
          </div>
          <p className="fin-muted">Limit {money(CREDIT_LIMIT)}. Fixed costs next month: {money(fixedCosts(s))}. Cash below zero at month end means bankruptcy.</p>
        </Panel>
      </div>
      <div className="fin-row"><button className="gx-btn gx-btn--primary" onClick={() => act(endMonth)} disabled={Boolean(s.over)}>Close month {s.month}</button></div>
      <div className="fin-grid">
        <Ledger history={s.history} />
        <Panel title="Net worth"><LineChart series={series} label="Net worth by month" /></Panel>
      </div>
    </Frame>
  );
}

export default memo(BusinessGame);
