import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { getRememberedEmail } from "../auth/storage.js";

const MAX_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate({ name, email, password }, isSignUp) {
  const errors = {};
  if (isSignUp && !name.trim()) errors.name = "Name is required.";
  if (!EMAIL_RE.test(email.trim())) errors.email = "Enter a valid email address.";
  if (!password) errors.password = "Password is required.";
  else if (isSignUp && password.length < 8) errors.password = "Use at least 8 characters.";
  return errors;
}

export default function LoginPage() {
  const { login, register } = useAuth();
  const remembered = getRememberedEmail();
  const [isSignUp, setIsSignUp] = useState(false);
  const [form, setForm] = useState({ name: "", email: remembered, password: "" });
  const [remember, setRemember] = useState(Boolean(remembered));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState(0);
  const [lockedFor, setLockedFor] = useState(0);

  useEffect(() => {
    if (lockedFor <= 0) return;
    const id = setTimeout(() => setLockedFor((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [lockedFor]);

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const switchMode = () => {
    setIsSignUp((v) => !v);
    setErrors({});
    setFormError("");
    setNotice("");
  };

  async function onSubmit(e) {
    e.preventDefault();
    setFormError("");
    setNotice("");
    if (lockedFor > 0) return;
    const found = validate(form, isSignUp);
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      if (isSignUp) {
        await register(form);
        setIsSignUp(false);
        setForm((f) => ({ ...f, name: "", password: "" }));
        setNotice("Account created. Please log in.");
      } else {
        await login({ ...form, remember });
      }
    } catch (err) {
      setFormError(err.message);
      if (!isSignUp) {
        const n = failures + 1;
        if (n >= MAX_ATTEMPTS) {
          setFailures(0);
          setLockedFor(LOCKOUT_SECONDS);
        } else setFailures(n);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="card">
      <h1>{isSignUp ? "Create account" : "Log in"}</h1>
      <form onSubmit={onSubmit} noValidate>
        {isSignUp && (
          <Field label="Name" error={errors.name}>
            <input value={form.name} onChange={update("name")} autoComplete="name" />
          </Field>
        )}
        <Field label="Email" error={errors.email}>
          <input type="email" value={form.email} onChange={update("email")} autoComplete="email" />
        </Field>
        <Field label="Password" error={errors.password}>
          <input
            type="password"
            value={form.password}
            onChange={update("password")}
            autoComplete={isSignUp ? "new-password" : "current-password"}
          />
        </Field>
        {!isSignUp && (
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember me
          </label>
        )}
        {notice && <p className="notice" role="status">{notice}</p>}
        {formError && <p className="error" role="alert">{formError}</p>}
        <button type="submit" disabled={busy || lockedFor > 0}>
          {lockedFor > 0 ? `Try again in ${lockedFor}s` : busy ? "Please wait…" : isSignUp ? "Sign up" : "Log in"}
        </button>
      </form>
      <p className="muted">
        {isSignUp ? "Already have an account?" : "No account yet?"}{" "}
        <button type="button" className="link" onClick={switchMode}>
          {isSignUp ? "Log in" : "Sign up"}
        </button>
      </p>
    </main>
  );
}

function Field({ label, error, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {error && <small className="error">{error}</small>}
    </label>
  );
}
