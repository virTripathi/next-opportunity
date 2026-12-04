import { useState, useEffect, useCallback } from 'react';

export type AppRoute = 'radar' | 'tracker' | 'outreach' | 'cv' | 'preferences' | 'setup';

export const ROUTE_PATHS: Record<AppRoute, string> = {
  radar: '/radar',
  tracker: '/tracker',
  outreach: '/outreach',
  cv: '/cv-intelligence',
  preferences: '/career-profile',
  setup: '/setup',
};

export const PATH_TO_ROUTE: Record<string, AppRoute> = {
  '/': 'radar',
  '/radar': 'radar',
  '/tracker': 'tracker',
  '/outreach': 'outreach',
  '/cv-intelligence': 'cv',
  '/cv': 'cv',
  '/career-profile': 'preferences',
  '/profile': 'preferences',
  '/preferences': 'preferences',
  '/setup': 'setup',
  '/onboarding': 'setup',
};

export function getRouteFromPath(pathname: string): AppRoute {
  const normalized =
    pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
  return PATH_TO_ROUTE[normalized] || 'radar';
}

export function navigateTo(target: AppRoute | string): void {
  const targetPath = (ROUTE_PATHS as Record<string, string>)[target] || target;
  if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
    window.history.pushState(null, '', targetPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}

export function useRouter() {
  const [currentPath, setCurrentPath] = useState<string>(() => {
    return typeof window !== 'undefined' ? window.location.pathname : '/radar';
  });

  const activeRoute = getRouteFromPath(currentPath);

  useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(window.location.pathname);
    };

    window.addEventListener('popstate', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
    };
  }, []);

  const navigate = useCallback((target: AppRoute | string) => {
    navigateTo(target);
    if (typeof window !== 'undefined') {
      setCurrentPath(window.location.pathname);
    }
  }, []);

  return {
    path: currentPath,
    route: activeRoute,
    navigate,
  };
}
