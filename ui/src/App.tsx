import AppLayout from '@/components/Layout/AppLayout';
import { useAuth } from '@/hooks/useAuth';

function App() {
  // Non-blocking auth check — fires in background, updates store when done.
  // If auth fails later, apiFetch redirects to /auth/login.
  useAuth();

  return (
    <div style={{ height: '100vh', display: 'flex' }}>
      <AppLayout />
    </div>
  );
}

export default App;
