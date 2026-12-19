import { useAuth } from "../auth/AuthContext.jsx";

export default function Dashboard() {
  const { user, logout } = useAuth();
  return (
    <main className="card">
      <h1>Welcome, {user.name}</h1>
      <p className="muted">
        Signed in as {user.email}. Session expires {new Date(user.expiresAt).toLocaleString()}.
      </p>
      <button onClick={logout}>Log out</button>
    </main>
  );
}
