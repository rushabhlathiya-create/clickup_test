import { memo, useCallback, useMemo, useReducer } from "react";
import {
  apply, BUILDINGS, canAfford, createColony, defenceOf, FOOD_PER_PERSON, foodNeed, housing, idleWorkers, JOBS, projection, raidStrength, RESOURCES, restoreColony, scoreOf, slotsFor,
} from "./resourceLogic.js";
import { KeyGuard, Meter, Stepper, useUiGame } from "./uiKit.jsx";

// Resource Management Game (UI game): turn-based colony survival. Rules live in resourceLogic.js.
const init = ({ settings, saved }) =>
  restoreColony(saved)
    ?? createColony({ days: Number(settings.days) || 30, difficulty: settings.difficulty, start: settings.start, events: settings.events !== false, seed: Math.floor(Math.random() * 2 ** 32) });

const EVENT_LABEL = { drought: "Drought", raid: "Raid", storm: "Storm", harvest: "Bountiful season", blight: "Blight" };
const ICON = { wood: "🪵", stone: "🪨", food: "🌾", energy: "⚡", tools: "🛠️" };
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

const Stockpile = memo(function Stockpile({ s, delta }) {
  return (
    <div className="sim__strip" aria-label="Stockpile">
      <div><span>Day </span><strong>{Math.min(s.day, s.days)}/{s.days}</strong></div>
      <div><span>Colonists </span><strong>{s.pop}</strong><small> / {housing(s)} room</small></div>
      {RESOURCES.map((r) => (
        <div key={r}>
          <span>{ICON[r]} {r} </span><strong className={r === "food" && s.res.food < foodNeed(s) ? "is-bad" : ""}>{s.res[r]}</strong>
          <small className={delta[r] < 0 ? "is-bad" : "is-good"}> {signed(delta[r])}/day</small>
        </div>
      ))}
    </div>
  );
});

const Workers = memo(function Workers({ s, dispatch, disabled }) {
  return (
    <section className="sim__panel" aria-labelledby="res-work">
      <h2 id="res-work">Workers <small>{idleWorkers(s)} idle</small></h2>
      <fieldset disabled={disabled}>
        <legend className="gx-muted">Each colonist eats {FOOD_PER_PERSON} food a day</legend>
        {Object.entries(JOBS).map(([id, j]) => (
          <div className="sim__row" key={id}>
            <span>{j.label} <small>{s.jobs[id]}/{slotsFor(s, id)} posts</small></span>
            <Stepper
              label={j.label}
              value={s.jobs[id]}
              onMinus={() => dispatch({ type: "assign", job: id, delta: -1 })}
              onPlus={() => dispatch({ type: "assign", job: id, delta: 1 })}
              minusDisabled={s.jobs[id] < 1}
              plusDisabled={idleWorkers(s) < 1 || s.jobs[id] >= slotsFor(s, id)}
            />
          </div>
        ))}
      </fieldset>
    </section>
  );
});

const Construction = memo(function Construction({ s, dispatch, disabled }) {
  return (
    <section className="sim__panel" aria-labelledby="res-build">
      <h2 id="res-build">Buildings</h2>
      <fieldset disabled={disabled}>
        {Object.entries(BUILDINGS).map(([id, b]) => (
          <div className="sim__row" key={id}>
            <span>{b.label} <strong>×{s.buildings[id]}</strong><br /><small>{b.note}. Cost {Object.entries(b.cost).map(([r, n]) => `${n} ${r}`).join(", ")}</small></span>
            <button type="button" className="gx-btn" disabled={!canAfford(s, id)} onClick={() => dispatch({ type: "build", id })} aria-label={`Build ${b.label}`}>Build</button>
          </div>
        ))}
      </fieldset>
    </section>
  );
});

const Outlook = memo(function Outlook({ s }) {
  const strength = raidStrength(s);
  return (
    <section className="sim__panel" aria-labelledby="res-outlook">
      <h2 id="res-outlook">Outlook</h2>
      {s.warning ? <p className="sim__warn" role="status">Tomorrow: {EVENT_LABEL[s.warning]}.</p> : <p className="gx-muted">No warnings for tomorrow.</p>}
      {s.active.length > 0 && <p>Active: {s.active.map((e) => `${EVENT_LABEL[e.type]} (${e.left}d)`).join(", ")}</p>}
      <p className="gx-muted">Raider strength {strength} · your defence {defenceOf(s)}</p>
      <p className="gx-muted">Hunger streak</p>
      <Meter value={s.starve} max={3} label="Days without enough food, of three allowed" />
    </section>
  );
});

const Log = memo(function Log({ log }) {
  return (
    <section className="sim__panel" aria-labelledby="res-log">
      <h2 id="res-log">Journal</h2>
      <ul className="sim__log" aria-live="polite">{log.map((l, i) => <li key={`${i}-${l}`}>{l}</li>)}</ul>
    </section>
  );
});

function ResourceManagement({ settings = {}, saved, paused, onScore, onSnapshot, onFinish }) {
  const [s, dispatch] = useReducer(apply, { settings, saved }, init);
  const score = scoreOf(s);
  useUiGame({ state: s, score, over: s.over, onSnapshot, onScore, onFinish, level: Math.min(s.day, s.days) });
  const delta = useMemo(() => projection(s).delta, [s]);
  const disabled = paused || !!s.over;
  const nextDay = useCallback(() => dispatch({ type: "next" }), []);
  return (
    <KeyGuard className="sim" label="Colony">
      <Stockpile s={s} delta={delta} />
      <div className="sim__cols">
        <Workers s={s} dispatch={dispatch} disabled={disabled} />
        <Construction s={s} dispatch={dispatch} disabled={disabled} />
        <Outlook s={s} />
      </div>
      <button type="button" className="gx-btn gx-btn--primary sim__end" onClick={nextDay} disabled={disabled}>End day {s.day}</button>
      <Log log={s.log} />
    </KeyGuard>
  );
}

export default memo(ResourceManagement);
