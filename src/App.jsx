import { useAuth } from "./auth/AuthContext.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import Dashboard from "./pages/Dashboard.jsx";

export default function App() {
  const { user } = useAuth();
  return user ? <Dashboard /> : <LoginPage />;
}
