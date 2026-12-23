import { useState, useEffect, useCallback } from 'react';

export type AppRoute =
  'radar' | 'tracker' | 'outreach' | 'profile' | 'setup' | 'extension' | 'job-detail';
export type ProfileTab = 'resume' | 'preferences' | 'autofill' | 'connections';
export type JobOriginTab = 'radar' | 'tracker' | 'outreach';

export const ROUTE_PATHS: Record<Exclude<AppRoute, 'job-detail'>, string> = {
  radar: '/radar',
  tracker: '/tracker',
  outreach: '/outreach',
  profile: '/profile',
  setup: '/setup',
  extension: '/extension',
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
  '/extension': 'extension',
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

export function getJobIdFromPath(pathname: string): string | null {
  const normalized = normalizePath(pathname);
  if (!normalized.startsWith('/jobs/')) {
    return null;
  }
  const raw = normalized.slice('/jobs/'.length);
  if (!raw || raw.includes('/')) {
    return null;
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function getJobOriginFromSearch(search: string = ''): JobOriginTab {
  const from = new URLSearchParams(search).get('from');
  if (from === 'tracker' || from === 'outreach' || from === 'radar') {
    return from;
  }
  return 'radar';
}

export function getRouteFromPath(pathname: string): AppRoute {
  const normalized = normalizePath(pathname);
  if (getJobIdFromPath(normalized)) {
    return 'job-detail';
  }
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
  if (params.get('drive_connected') === 'true') {
    return 'connections';
  }
  const normalized = normalizePath(pathname);
  if (normalized === '/career-profile' || normalized === '/preferences') {
    return 'preferences';
  }
  return 'resume';
}

export function loginDestination(search: string): string {
  const target = new URLSearchParams(search).get('next');
  if (!target || !target.startsWith('/') || target.startsWith('//') || target.includes('\\'))
    return '/radar';
  const path = normalizePath(target.split(/[?#]/)[0]);
  return Object.hasOwn(PATH_TO_ROUTE, path) || getJobIdFromPath(path) ? target : '/radar';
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
  const jobId = getJobIdFromPath(locationState.pathname);
  const jobOrigin = getJobOriginFromSearch(locationState.search);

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

  const navigateToJob = useCallback(
    (targetJobId: string, from: JobOriginTab = 'radar') => {
      navigate(`/jobs/${encodeURIComponent(targetJobId)}?from=${from}`);
    },
    [navigate],
  );

  return {
    path: locationState.pathname,
    search: locationState.search,
    route: activeRoute,
    profileTab,
    jobId,
    jobOrigin,
    navigate,
    navigateToJob,
  };
}
