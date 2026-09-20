import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ThemeProvider, useTheme } from './hooks/useTheme';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { Dashboard } from './pages/Dashboard';
import { AuthPage } from './pages/AuthPage';
function ProtectedDashboard() {
  const { user, loading } = useAuth();
  if (loading) return <main className="loading-page" role="status">正在恢复登录状态…</main>;
  return user ? <Dashboard key={user.id ?? user.username} /> : <Navigate to="/login" replace />;
}
export function Notifications() {
  const { theme } = useTheme();
  return (
    <Toaster
      theme={theme}
      position="top-right"
      expand
      closeButton
      duration={3800}
      gap={10}
      offset={18}
      mobileOffset={12}
      className="agropulse-toaster"
      toastOptions={{ className: 'agropulse-toast' }}
    />
  );
}
export const App = () => <ThemeProvider><AuthProvider><BrowserRouter><Routes>
  <Route path="/" element={<Navigate to="/dashboard" replace />} />
  <Route path="/dashboard" element={<ProtectedDashboard />} />
  <Route path="/login" element={<AuthPage key="login" mode="login" />} />
  <Route path="/register" element={<AuthPage key="register" mode="register" />} />
  <Route path="*" element={<Navigate to="/dashboard" replace />} />
</Routes></BrowserRouter><Notifications /></AuthProvider></ThemeProvider>;
export default App;
