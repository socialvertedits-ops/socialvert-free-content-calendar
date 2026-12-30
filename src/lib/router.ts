import { useEffect, useState } from 'react';

/**
 * Hash routing ("#/calendar"). GitHub Pages serves static files only, so a
 * hash keeps every route working on refresh without a server-side fallback.
 */
export type Route =
  | 'dashboard'
  | 'calendar'
  | 'ideas'
  | 'pillars'
  | 'campaigns'
  | 'settings'
  | 'privacy';

const ROUTES: Route[] = ['dashboard', 'calendar', 'ideas', 'pillars', 'campaigns', 'settings', 'privacy'];

function parse(hash: string): Route {
  const name = hash.replace(/^#\/?/, '').split(/[/?]/)[0] ?? '';
  return (ROUTES as string[]).includes(name) ? (name as Route) : 'dashboard';
}

export function navigate(route: Route): void {
  const target = `#/${route}`;
  if (window.location.hash !== target) window.location.hash = target;
  window.scrollTo({ top: 0 });
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parse(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
