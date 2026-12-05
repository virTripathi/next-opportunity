import { useState, useEffect, useCallback } from 'react';

export type AppRoute = 'radar' | 'tracker' | 'outreach' | 'profile' | 'setup';
export type ProfileTab = 'resume' | 'preferences' | 'autofill' | 'connections';

export const ROUTE_PATHS: Record<AppRoute, string> = {
  radar: '/radar',
  tracker: '/tracker',
  outreach: '/outreach',
  profile: '/profile',
  setup: '/setup',
};

export const PATH_TO_ROUTE: Record<string, AppRoute> = {
  '/': 'radar',
  '/radar': 'radar',
  '/tracker': 'tracker',
  '/outreach': 'outreach',
  '/profile': 'profile',
  '/cv-intelligence': 'profile',
  '/cv': 'profile',
  '/career-profile': 'profile',
  '/preferences': 'profile',
  '/setup': 'setup',
  '/onboarding': 'setup',
};

const VALID_PROFILE_TABS: readonly ProfileTab[] = [
  'resume',
  'preferences',
  'autofill',
  'connections',
];

function normalizePath(pathname: string): string {
  return pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
}

export function getRouteFromPath(pathname: string): AppRoute {
  const normalized = normalizePath(pathname);
  return PATH_TO_ROUTE[normalized] || 'radar';
}

/**
 * Resolves the active Profile tab from `?tab=` query parameter or legacy route aliases.
 */
export function getProfileTabFromLocation(pathname: string, search: string = ''): ProfileTab {
  const params = new URLSearchParams(search);
  const queryTab = params.get('tab') as ProfileTab | null;
  if (queryTab && VALID_PROFILE_TABS.includes(queryTab)) {
    return queryTab;
  }
  if (params.get('drive_connected') === 'true' || params.get('code')) {
    return 'connections';
  }
  const normalized = normalizePath(pathname);
  if (normalized === '/career-profile' || normalized === '/preferences') {
    return 'preferences';
  }
  return 'resume';
}

export function navigateTo(target: AppRoute | string): void {
  const targetPath = (ROUTE_PATHS as Record<string, string>)[target] || target;
  if (typeof window !== 'undefined') {
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== targetPath) {
      window.history.pushState(null, '', targetPath);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }
}

export function useRouter() {
  const [locationState, setLocationState] = useState<{ pathname: string; search: string }>(() => ({
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/radar',
    search: typeof window !== 'undefined' ? window.location.search : '',
  }));

  const activeRoute = getRouteFromPath(locationState.pathname);
  const profileTab = getProfileTabFromLocation(locationState.pathname, locationState.search);

  useEffect(() => {
    const handleLocationChange = () => {
      setLocationState({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    };

    window.addEventListener('popstate', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
    };
  }, []);

  const navigate = useCallback((target: AppRoute | string) => {
    navigateTo(target);
    if (typeof window !== 'undefined') {
      setLocationState({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    }
  }, []);

  return {
    path: locationState.pathname,
    search: locationState.search,
    route: activeRoute,
    profileTab,
    navigate,
  };
}
