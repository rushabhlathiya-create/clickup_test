import { memo, useMemo, useState } from "react";
import { CENTRAL_LIMIT, approveLoan, bankScore, borrowCentral, capitalRatio, createGame, denyLoan, endQuarter, equityOf, grade, lendingRate, loanBook, recoveryRate, repayCentral, reserveNeed, setDepositRate, setSpread, MIN_CAPITAL, validate } from "./bankLogic.js";
import { isSaved, newSeed, pct } from "./common.js";
import { Frame, LineChart, Meter, Panel, Slider } from "./parts.jsx";
import useUiGame from "./useUiGame.js";

const k = (n) => `${Math.round(n).toLocaleString("en-US")}k`;

const Application = memo(function Application({ app, rate, onApprove, onDeny }) {
  return (
    <li className="fin-panel">
      <strong>{app.name}</strong> <span className="fin-muted">{app.purpose}</span>
      <p style={{ margin: "0.2rem 0" }}>
        Wants {k(app.amount)} for {app.term} quarters at {pct(rate)}. Credit score {app.creditScore} (grade {grade(app.creditScore)}), debt-to-income {Math.round(app.dti * 100)}%, income {app.income}k, {app.collateral ? `collateral (recovers ${Math.round(recoveryRate(true) * 100)}%)` : "unsecured"}.
      </p>
      <div className="fin-row">
        <button className="gx-btn gx-btn--primary" onClick={() => onApprove(app.id)}>Approve</button>
        <button className="gx-btn" onClick={() => onDeny(app.id)}>Deny</button>
      </div>
    </li>
  );
});

function BankGame({ settings, saved, paused, onScore, onSnapshot, onFinish }) {
  const { state: s, act } = useUiGame({
    init: () => (isSaved(saved, "bank", validate) ? saved : createGame({ settings, seed: newSeed() })),
    scoreOf: bankScore, levelOf: (x) => x.quarter, paused, onScore, onSnapshot, onFinish,
  });
  const [cb, setCb] = useState(500);
  const equity = equityOf(s);
  const ratio = capitalRatio(s);
  const series = useMemo(() => [{ label: "Equity", color: "#4ade80", points: [s.startEquity, ...s.history.map((h) => h.equity)] }], [s.history, s.startEquity]);
  const last = s.history[s.history.length - 1];
  const stats = [
    { label: "Quarter", value: `${s.quarter}/${s.quarters}` }, { label: "Reserves", value: k(s.reserves), tone: s.reserves < reserveNeed(s) * 1.3 ? "bad" : undefined },
    { label: "Loans", value: k(loanBook(s)) }, { label: "Deposits", value: k(s.deposits) }, { label: "Equity", value: k(equity), tone: equity >= s.startEquity ? "ok" : "bad" },
    { label: "Capital ratio", value: pct(ratio), tone: ratio < MIN_CAPITAL ? "bad" : "ok" }, { label: "Base rate", value: pct(s.baseRate) },
  ];
  return (
    <Frame stats={stats} notice={s.notice} banner={s.macro?.text}>
      <div className="fin-grid">
        <Panel title="Rates">
          <Slider id="bank-spread" label="Lending margin" value={Math.round(s.spread * 1000) / 10} min={1} max={10} step={0.5} onChange={(v) => act(setSpread, v / 100)} format={(v) => `${v}%`} />
          <Slider id="bank-dep" label="Deposit rate" value={Math.round(s.depositRate * 1000) / 10} min={0} max={Math.round((s.baseRate + 0.03) * 1000) / 10} step={0.5} onChange={(v) => act(setDepositRate, v / 100)} format={(v) => `${v}%`} />
          <p className="fin-muted">Loans price at base + margin = {pct(lendingRate(s))}. High margins attract riskier borrowers; high deposit rates attract funding but cost profit.</p>
        </Panel>
        <Panel title="Liquidity">
          <Meter label="Reserves vs requirement" value={s.reserves} max={Math.max(1, reserveNeed(s) * 3)} tone={s.reserves < reserveNeed(s) * 1.3 ? "bad" : "ok"} />
          <p className="fin-muted">Required reserves {k(reserveNeed(s))} (10% of deposits). Central bank loans {k(s.borrowed)} of {CENTRAL_LIMIT}k at base + 2%.</p>
          <div className="fin-row">
            <label htmlFor="bank-cb">Amount (k)</label>
            <input id="bank-cb" className="fin-input" type="number" min="100" step="100" value={cb} onChange={(e) => setCb(Number(e.target.value))} />
            <button className="gx-btn" onClick={() => act(borrowCentral, cb)}>Borrow</button>
            <button className="gx-btn" onClick={() => act(repayCentral, cb)}>Repay</button>
          </div>
        </Panel>
        <Panel title="Equity">
          <LineChart series={series} label="Bank equity by quarter" height={110} />
          {last && <p className="fin-muted">Last quarter: interest {k(last.interest)}, costs {k(last.costs)}, loan losses {k(last.losses)}, profit {last.profit}k{last.forced ? " (forced loan sale!)" : ""}.</p>}
        </Panel>
      </div>
      <Panel title={`Loan applications (${s.queue.length})`}>
        {s.queue.length === 0 && <p className="fin-muted">No applications left this quarter.</p>}
        <ul className="fin-list">
          {s.queue.map((a) => <Application key={a.id} app={a} rate={lendingRate(s)} onApprove={(id) => act(approveLoan, id)} onDeny={(id) => act(denyLoan, id)} />)}
        </ul>
      </Panel>
      <div className="fin-row"><button className="gx-btn gx-btn--primary" onClick={() => act(endQuarter)}>End quarter {s.quarter}</button><span className="fin-muted">Open applications lapse. Capital ratio must stay above 8% (regulators close you below 4%).</span></div>
    </Frame>
  );
}

export default memo(BankGame);
