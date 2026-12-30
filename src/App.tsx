import { useEffect } from 'react';
import { ContentEditorProvider } from './components/ContentEditor';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/ui';
import { useRoute } from './lib/router';
import { CalendarPage } from './pages/CalendarPage';
import { Campaigns } from './pages/Campaigns';
import { Dashboard } from './pages/Dashboard';
import { Ideas } from './pages/Ideas';
import { Onboarding } from './pages/Onboarding';
import { Pillars } from './pages/Pillars';
import { Privacy } from './pages/Privacy';
import { Settings } from './pages/Settings';
import { StoreProvider, useStore } from './state/store';

function Screens() {
  const { workspace } = useStore();
  const route = useRoute();

  // Start every screen at the top. Signing up (and deleting the workspace)
  // swaps the whole screen without changing the route, so watch that too.
  const hasWorkspace = workspace !== null;
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [route, hasWorkspace]);

  // No workspace in this browser yet: onboarding (the privacy notice stays reachable).
  if (!workspace) {
    return route === 'privacy' ? <Privacy standalone /> : <Onboarding />;
  }

  return (
    <ContentEditorProvider>
      <Layout route={route}>
        {route === 'dashboard' && <Dashboard />}
        {route === 'calendar' && <CalendarPage />}
        {route === 'ideas' && <Ideas />}
        {route === 'pillars' && <Pillars />}
        {route === 'campaigns' && <Campaigns />}
        {route === 'settings' && <Settings />}
        {route === 'privacy' && <Privacy standalone={false} />}
      </Layout>
    </ContentEditorProvider>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <ToastProvider>
        <Screens />
      </ToastProvider>
    </StoreProvider>
  );
}
