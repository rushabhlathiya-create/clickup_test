import { useAuth } from "./auth/AuthContext.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import Platform from "./pages/Platform.jsx";

export default function App() {
  const { user } = useAuth();
  return user ? <Platform key={user.email} /> : <LoginPage />;
}
