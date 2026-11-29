import { describe, it, expect, beforeEach } from 'vitest';
import { getRouteFromPath, navigateTo, ROUTE_PATHS } from '../router/router';

describe('Router & Path Resolution', () => {
  beforeEach(() => {
    window.history.pushState(null, '', '/');
  });

  it('maps paths to correct active routes', () => {
    expect(getRouteFromPath('/')).toBe('radar');
    expect(getRouteFromPath('/radar')).toBe('radar');
    expect(getRouteFromPath('/tracker')).toBe('tracker');
    expect(getRouteFromPath('/outreach')).toBe('outreach');
    expect(getRouteFromPath('/cv-intelligence')).toBe('cv');
    expect(getRouteFromPath('/cv')).toBe('cv');
    expect(getRouteFromPath('/career-profile')).toBe('preferences');
    expect(getRouteFromPath('/profile')).toBe('preferences');
    expect(getRouteFromPath('/preferences')).toBe('preferences');
    expect(getRouteFromPath('/setup')).toBe('setup');
    expect(getRouteFromPath('/unknown-path')).toBe('radar');
  });

  it('provides canonical URLs for each view', () => {
    expect(ROUTE_PATHS.radar).toBe('/radar');
    expect(ROUTE_PATHS.tracker).toBe('/tracker');
    expect(ROUTE_PATHS.outreach).toBe('/outreach');
    expect(ROUTE_PATHS.cv).toBe('/cv-intelligence');
    expect(ROUTE_PATHS.preferences).toBe('/career-profile');
    expect(ROUTE_PATHS.setup).toBe('/setup');
  });

  it('updates window.location.pathname on navigateTo', () => {
    navigateTo('tracker');
    expect(window.location.pathname).toBe('/tracker');

    navigateTo('cv');
    expect(window.location.pathname).toBe('/cv-intelligence');

    navigateTo('preferences');
    expect(window.location.pathname).toBe('/career-profile');

    navigateTo('radar');
    expect(window.location.pathname).toBe('/radar');
  });
});
