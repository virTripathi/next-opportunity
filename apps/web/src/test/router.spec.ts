import { loginDestination } from '../router/router';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  getRouteFromPath,
  getProfileTabFromLocation,
  getJobIdFromPath,
  getJobOriginFromSearch,
  navigateTo,
  ROUTE_PATHS,
} from '../router/router';

describe('Router & Path Resolution', () => {
  beforeEach(() => {
    window.history.pushState(null, '', '/');
  });

  it('maps canonical and legacy paths to active routes', () => {
    expect(getRouteFromPath('/')).toBe('radar');
    expect(getRouteFromPath('/radar')).toBe('radar');
    expect(getRouteFromPath('/tracker')).toBe('tracker');
    expect(getRouteFromPath('/outreach')).toBe('outreach');
    expect(getRouteFromPath('/profile')).toBe('profile');
    expect(getRouteFromPath('/cv-intelligence')).toBe('profile');
    expect(getRouteFromPath('/cv')).toBe('profile');
    expect(getRouteFromPath('/career-profile')).toBe('profile');
    expect(getRouteFromPath('/preferences')).toBe('profile');
    expect(getRouteFromPath('/setup')).toBe('setup');
    expect(getRouteFromPath('/onboarding')).toBe('setup');
    expect(getRouteFromPath('/extension')).toBe('extension');
    expect(getRouteFromPath('/jobs/job-123')).toBe('job-detail');
    expect(getRouteFromPath('/unknown-path')).toBe('radar');
  });

  it('extracts jobId and origin tab from /jobs/:jobId URLs', () => {
    expect(getJobIdFromPath('/jobs/job-123')).toBe('job-123');
    expect(getJobIdFromPath('/jobs/abc%20def/')).toBe('abc def');
    expect(getJobIdFromPath('/jobs')).toBeNull();
    expect(getJobOriginFromSearch('?from=tracker')).toBe('tracker');
    expect(getJobOriginFromSearch('?from=outreach')).toBe('outreach');
    expect(getJobOriginFromSearch('')).toBe('radar');
  });

  it('resolves profile tab from query parameter or legacy path', () => {
    expect(getProfileTabFromLocation('/profile', '')).toBe('resume');
    expect(getProfileTabFromLocation('/profile', '?tab=connections')).toBe('connections');
    expect(getProfileTabFromLocation('/cv-intelligence', '')).toBe('resume');
    expect(getProfileTabFromLocation('/career-profile', '')).toBe('preferences');
    expect(getProfileTabFromLocation('/preferences', '')).toBe('preferences');
    expect(getProfileTabFromLocation('/career-profile', '?tab=autofill')).toBe('autofill');
  });

  it('provides canonical URLs for each top-level view', () => {
    expect(ROUTE_PATHS.radar).toBe('/radar');
    expect(ROUTE_PATHS.tracker).toBe('/tracker');
    expect(ROUTE_PATHS.outreach).toBe('/outreach');
    expect(ROUTE_PATHS.profile).toBe('/profile');
    expect(ROUTE_PATHS.setup).toBe('/setup');
    expect(ROUTE_PATHS.extension).toBe('/extension');
  });

  it('updates window.location.pathname on navigateTo', () => {
    navigateTo('tracker');
    expect(window.location.pathname).toBe('/tracker');

    navigateTo('profile');
    expect(window.location.pathname).toBe('/profile');

    navigateTo('radar');
    expect(window.location.pathname).toBe('/radar');
  });
});

describe('login destination', () => {
  it('keeps private routes and rejects outside destinations', () => {
    expect(loginDestination('?next=%2Ftracker%3Fstage%3Dsaved')).toBe('/tracker?stage=saved');
    expect(loginDestination('?next=%2Fjobs%2F123')).toBe('/jobs/123');
    expect(loginDestination('?next=%2F%2Fexample.org')).toBe('/radar');
    expect(loginDestination('?next=https://example.org')).toBe('/radar');
  });
});
