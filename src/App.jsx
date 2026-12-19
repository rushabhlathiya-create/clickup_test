import { useAuth } from "./auth/AuthContext.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import GameSelect from "./pages/GameSelect.jsx";

export default function App() {
  const { user } = useAuth();
  return user ? <GameSelect key={user.email} /> : <LoginPage />;
}
