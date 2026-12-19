import { memo, useCallback, useMemo, useReducer } from "react";
import {
  apply, createCompany, DEPARTMENTS, forecast, goalOf, headcount, HIRE_FEE, INDUSTRIES, MAX_MARKETING, money, PROJECTS, restoreCompany, scoreOf, valuationOf,
} from "./businessLogic.js";
import { KeyGuard, Meter, Stepper, useUiGame } from "./uiKit.jsx";

// Business Management Simulator (UI game). Rules live in businessLogic.js; this component only renders and dispatches.
const init = ({ settings, saved }) =>
  restoreCompany(saved)
    ?? createCompany({ industry: settings.industry, difficulty: settings.difficulty, quarters: Number(settings.quarters) || 12, seed: Math.floor(Math.random() * 2 ** 32) });

const Strip = memo(function Strip({ s }) {
  const valuation = valuationOf(s);
  const goal = goalOf(s);
  return (
    <div className="sim__strip" aria-label="Company overview">
      <div><span>Quarter </span><strong>{Math.min(s.quarter + 1, s.quarters)}/{s.quarters}</strong></div>
      <div><span>Cash </span><strong className={s.cash < 0 ? "is-bad" : ""}>{money(s.cash)}</strong></div>
      <div><span>Valuation </span><strong>{money(valuation)}</strong></div>
      <div style={{ flex: "1 1 8rem" }}><span>Goal {money(goal)}</span><Meter value={valuation} max={goal} label="Progress to valuation goal" /></div>
    </div>
  );
});

const Team = memo(function Team({ staff, cash, dispatch, disabled }) {
  return (
    <section className="sim__panel" aria-labelledby="biz-team">
      <h2 id="biz-team">Departments</h2>
      <fieldset disabled={disabled}>
        <legend className="gx-muted">Hiring costs {money(HIRE_FEE)} per person</legend>
        {Object.entries(DEPARTMENTS).map(([id, d]) => (
          <div className="sim__row" key={id}>
            <span>{d.label} <small>{money(d.salary)}/qtr each</small></span>
            <Stepper
              label={d.label}
              value={staff[id]}
              onMinus={() => dispatch({ type: "fire", dept: id })}
              onPlus={() => dispatch({ type: "hire", dept: id })}
              minusDisabled={staff[id] <= (id === "rd" ? 0 : 1)}
              plusDisabled={cash < HIRE_FEE}
            />
          </div>
        ))}
      </fieldset>
    </section>
  );
});

const Pricing = memo(function Pricing({ price, marketing, refPrice, dispatch, disabled }) {
  return (
    <section className="sim__panel" aria-labelledby="biz-price">
      <h2 id="biz-price">Pricing &amp; marketing</h2>
      <fieldset disabled={disabled}>
        <label htmlFor="biz-price-in">Price per unit: <strong>${price}</strong></label>
        <input id="biz-price-in" type="range" min={Math.round(refPrice * 0.5)} max={refPrice * 2} step={1} value={price} onChange={(e) => dispatch({ type: "price", value: e.target.value })} />
        <label htmlFor="biz-mkt-in">Marketing budget per quarter: <strong>{money(marketing)}</strong></label>
        <input id="biz-mkt-in" type="range" min={0} max={MAX_MARKETING} step={500} value={marketing} onChange={(e) => dispatch({ type: "marketing", value: e.target.value })} />
      </fieldset>
    </section>
  );
});

const Development = memo(function Development({ project, quality, dispatch, disabled }) {
  return (
    <section className="sim__panel" aria-labelledby="biz-dev">
      <h2 id="biz-dev">Product development <small>quality {Math.round(quality)}/100</small></h2>
      <fieldset disabled={disabled}>
        {project ? (
          <div className="sim__row">
            <span>
              {PROJECTS[project.id].label}
              <Meter value={project.progress} max={PROJECTS[project.id].points} label="Project progress" />
            </span>
            <button type="button" className="gx-btn" onClick={() => dispatch({ type: "project", id: null })}>Cancel</button>
          </div>
        ) : (
          Object.entries(PROJECTS).map(([id, p]) => (
            <div className="sim__row" key={id}>
              <span>{p.label} <small>+{p.quality} quality, {money(p.costPerQuarter)}/qtr, {p.points} R&amp;D points</small></span>
              <button type="button" className="gx-btn" onClick={() => dispatch({ type: "project", id })}>Start</button>
            </div>
          ))
        )}
      </fieldset>
    </section>
  );
});

const Market = memo(function Market({ s, f }) {
  return (
    <section className="sim__panel" aria-labelledby="biz-market">
      <h2 id="biz-market">Market &amp; forecast</h2>
      <table>
        <thead><tr><th scope="col">Company</th><th scope="col">Quality</th><th scope="col">Price</th></tr></thead>
        <tbody>
          <tr><th scope="row">You</th><td>{Math.round(s.quality)}</td><td>${s.price}</td></tr>
          {s.rivals.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td>{Math.round(r.quality)}</td><td>${r.price}</td></tr>)}
        </tbody>
      </table>
      <p style={{ margin: "0.4rem 0 0" }}>
        Next quarter: share <strong>{Math.round(f.share * 100)}%</strong>, demand {f.demand.toLocaleString()} units, you can serve {Math.min(f.capacitySales, f.capacityOps).toLocaleString()}.
        {" "}Projected profit <strong className={f.profit < 0 ? "is-bad" : "is-good"}>{money(f.profit)}</strong>.
      </p>
      {f.demand > Math.min(f.capacitySales, f.capacityOps) && <p className="sim__warn" role="note">Demand exceeds capacity: hire {f.capacitySales < f.capacityOps ? "sales reps" : "operations staff"}.</p>}
    </section>
  );
});

const Reports = memo(function Reports({ history }) {
  const rows = history.slice(-4).reverse();
  return (
    <section className="sim__panel" aria-labelledby="biz-reports">
      <h2 id="biz-reports">Quarterly reports</h2>
      {rows.length === 0 ? <p className="gx-muted">No reports yet. End your first quarter.</p> : (
        <table>
          <thead><tr><th scope="col">Qtr</th><th scope="col">Units</th><th scope="col">Revenue</th><th scope="col">Costs</th><th scope="col">Profit</th><th scope="col">Value</th></tr></thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.quarter}>
                <th scope="row">Q{h.quarter}</th><td>{h.units.toLocaleString()}</td><td>{money(h.revenue)}</td>
                <td>{money(h.cogs + h.salaries + h.marketing + h.rd + h.overhead)}</td>
                <td className={h.profit < 0 ? "is-bad" : "is-good"}>{money(h.profit)}</td><td>{money(h.valuation)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
});

const Log = memo(function Log({ log }) {
  return (
    <section className="sim__panel" aria-labelledby="biz-log">
      <h2 id="biz-log">News</h2>
      <ul className="sim__log" aria-live="polite">{log.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
    </section>
  );
});

function BusinessManagement({ settings = {}, saved, paused, onScore, onSnapshot, onFinish }) {
  const [s, dispatch] = useReducer(apply, { settings, saved }, init);
  const score = scoreOf(s);
  useUiGame({ state: s, score, over: s.over, onSnapshot, onScore, onFinish, level: s.quarter });
  const f = useMemo(() => forecast(s), [s]);
  const disabled = paused || !!s.over;
  const endQuarter = useCallback(() => dispatch({ type: "endQuarter" }), []);
  const refPrice = INDUSTRIES[s.industry].refPrice;
  return (
    <KeyGuard className="sim" label={`${INDUSTRIES[s.industry].label} company`}>
      <Strip s={s} />
      <div className="sim__cols">
        <Team staff={s.staff} cash={s.cash} dispatch={dispatch} disabled={disabled} />
        <Pricing price={s.price} marketing={s.marketing} refPrice={refPrice} dispatch={dispatch} disabled={disabled} />
        <Development project={s.project} quality={s.quality} dispatch={dispatch} disabled={disabled} />
        <Market s={s} f={f} />
      </div>
      <button type="button" className="gx-btn gx-btn--primary sim__end" onClick={endQuarter} disabled={disabled}>
        End quarter {s.quarter + 1} ({headcount(s)} staff)
      </button>
      <div className="sim__cols">
        <Reports history={s.history} />
        <Log log={s.log} />
      </div>
    </KeyGuard>
  );
}

export default memo(BusinessManagement);
