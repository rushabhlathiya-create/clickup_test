import { memo, useMemo } from "react";
import "./finance.css";

export const Stat = memo(function Stat({ label, value, tone }) {
  return (
    <div className={`fin-stat${tone ? ` fin-stat--${tone}` : ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
});

// Page frame: stats strip, notice line (announced to screen readers) and content.
export const Frame = memo(function Frame({ stats, notice, banner, children }) {
  return (
    <div className="fin-root">
      <div className="fin-stats" role="group" aria-label="Key figures">
        {stats.map((s) => <Stat key={s.label} {...s} />)}
      </div>
      {banner && <p className="fin-banner" role="status">{banner}</p>}
      <p className={`fin-notice${notice?.type === "error" ? " is-error" : ""}`} role={notice?.type === "error" ? "alert" : "status"}>{notice?.text ?? " "}</p>
      {children}
    </div>
  );
});

export const Panel = memo(function Panel({ title, children, className = "" }) {
  return (
    <section className={`fin-panel ${className}`} aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
});

export const Slider = memo(function Slider({ id, label, value, min, max, step = 1, onChange, format = (v) => v }) {
  return (
    <div className="fin-slider">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-valuetext={String(format(value))} />
      <output htmlFor={id}>{format(value)}</output>
    </div>
  );
});

// Minimal responsive SVG line chart. series: [{ label, color, points: number[] }].
export const LineChart = memo(function LineChart({ series, height = 150, label }) {
  const geo = useMemo(() => {
    const all = series.flatMap((s) => s.points);
    if (all.length < 2) return null;
    let lo = Math.min(...all);
    let hi = Math.max(...all);
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const n = Math.max(...series.map((s) => s.points.length));
    const x = (i) => 4 + (i / Math.max(1, n - 1)) * 292;
    const y = (v) => 8 + (1 - (v - lo) / (hi - lo)) * 124;
    return { lo, hi, paths: series.map((s) => ({ ...s, d: s.points.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ") })) };
  }, [series]);
  if (!geo) return <div className="fin-chart fin-muted">Not enough data yet.</div>;
  const last = series.map((s) => `${s.label} ${Math.round(s.points[s.points.length - 1]).toLocaleString("en-US")}`).join(", ");
  return (
    <figure className="fin-chart">
      <svg viewBox="0 0 300 140" preserveAspectRatio="none" role="img" aria-label={`${label}. Latest: ${last}. Range ${Math.round(geo.lo)} to ${Math.round(geo.hi)}.`} style={{ height }}>
        <line x1="4" x2="296" y1="132" y2="132" stroke="var(--gx-border)" />
        {geo.paths.map((p) => <path key={p.label} d={p.d} fill="none" stroke={p.color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <figcaption>
        {series.map((s) => <span key={s.label} style={{ color: s.color }}>● {s.label}</span>)}
        <span className="fin-muted">low {Math.round(geo.lo).toLocaleString("en-US")} / high {Math.round(geo.hi).toLocaleString("en-US")}</span>
      </figcaption>
    </figure>
  );
});

export const Meter = memo(function Meter({ label, value, max, tone = "ok" }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="fin-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      <div className={`fin-meter__bar fin-meter__bar--${tone}`} style={{ width: `${pct}%` }} />
      <span>{label}: {Math.round(value)}/{max}</span>
    </div>
  );
});
