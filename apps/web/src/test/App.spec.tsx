import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import App from '../App';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getAuthStatus: vi.fn().mockResolvedValue({
      edition: 'community',
      registrationAllowed: false,
      hasAdmin: true,
      userCount: 1,
    }),
    getProfile: vi.fn().mockResolvedValue(null),
    getApplications: vi.fn().mockResolvedValue([]),
    getRankedJobs: vi.fn().mockResolvedValue([]),
    getStorageAccounts: vi.fn().mockResolvedValue([]),
    getPreferences: vi.fn().mockResolvedValue({
      rankingWeights: {
        experience: 0.4,
        skills: 0.3,
        title: 0.15,
        workMode: 0.1,
        compensation: 0.05,
      },
    }),
    getToken: vi.fn().mockReturnValue(null),
    setOnUnauthorized: vi.fn(),
    refreshTokens: vi.fn().mockResolvedValue({ accessToken: 'valid-token-123' }),
    logout: vi.fn().mockResolvedValue(undefined),
  },
}));

describe('App Component & Authentication Gate', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.pushState(null, '', '/');
    vi.clearAllMocks();
    vi.mocked(api.getToken).mockReturnValue(null);
  });

  it('renders login screen when unauthenticated', async () => {
    render(<App />);

    expect(
      await screen.findByText(/Local-first zero-leakage job discovery platform/i),
    ).toBeInTheDocument();
  });

  it('displays session expired message when auth:unauthorized event is dispatched', async () => {
    render(<App />);

    act(() => {
      window.dispatchEvent(new Event('auth:unauthorized'));
    });

    expect(
      await screen.findByText(/Authentication credentials expired\. Please sign in again\./i),
    ).toBeInTheDocument();
  });

  it('renders dashboard navigation when authenticated user exists without localStorage tokens', async () => {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'admin' }),
    );
    localStorage.setItem('no_onboarding_completed_user-1', 'true');
    vi.mocked(api.getToken).mockReturnValue('valid-token-123');
    vi.mocked(api.getProfile).mockResolvedValue({
      id: 'user-1',
      name: 'Test Candidate',
      headline: 'Software Engineer',
      skills: [{ name: 'TypeScript', years: 5 }],
      targetTitles: ['Backend Engineer'],
    } as any);

    render(<App />);

    expect(await screen.findByText('Tracker')).toBeInTheDocument();
    expect(screen.getByText('Explore Opportunities')).toBeInTheDocument();
    expect(screen.getByText('CV Intelligence')).toBeInTheDocument();
  });

  it('hydrates in-memory session via HttpOnly refresh cookie when no_user exists without in-memory token', async () => {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'admin' }),
    );
    localStorage.setItem('no_onboarding_completed_user-1', 'true');
    vi.mocked(api.getToken).mockReturnValue(null);
    vi.mocked(api.refreshTokens).mockImplementation(async () => {
      vi.mocked(api.getToken).mockReturnValue('hydrated-memory-token');
      return { accessToken: 'hydrated-memory-token' };
    });
    vi.mocked(api.getProfile).mockResolvedValue({
      id: 'user-1',
      name: 'Test Candidate',
      headline: 'Software Engineer',
      skills: [{ name: 'TypeScript', years: 5 }],
      targetTitles: ['Backend Engineer'],
    } as any);

    render(<App />);

    expect(await screen.findByText('Tracker')).toBeInTheDocument();
    expect(api.refreshTokens).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('no_access_token')).toBeNull();
  });

  it('updates URL route to /tracker when Tracker navigation button is clicked', async () => {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'admin' }),
    );
    localStorage.setItem('no_onboarding_completed_user-1', 'true');
    vi.mocked(api.getToken).mockReturnValue('valid-token-123');
    vi.mocked(api.getProfile).mockResolvedValue({
      id: 'user-1',
      name: 'Test Candidate',
      headline: 'Software Engineer',
      skills: [{ name: 'TypeScript', years: 5 }],
      targetTitles: ['Backend Engineer'],
    } as any);

    render(<App />);

    const trackerBtn = await screen.findByRole('button', { name: /tracker/i });
    fireEvent.click(trackerBtn);

    expect(window.location.pathname).toBe('/tracker');
  });

  it('deep links to /cv-intelligence directly based on initial window.location', async () => {
    window.history.pushState(null, '', '/cv-intelligence');

    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'admin' }),
    );
    localStorage.setItem('no_onboarding_completed_user-1', 'true');
    vi.mocked(api.getToken).mockReturnValue('valid-token-123');
    vi.mocked(api.getProfile).mockResolvedValue({
      id: 'user-1',
      name: 'Test Candidate',
      headline: 'Software Engineer',
      skills: [{ name: 'TypeScript', years: 5 }],
      targetTitles: ['Backend Engineer'],
    } as any);

    render(<App />);

    expect(await screen.findByText(/CV Intelligence & Skill Alignment/i)).toBeInTheDocument();
  });

  it('uses proxied /docs link in footer and includes visible language label in accessible name', async () => {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'admin' }),
    );
    localStorage.setItem('no_onboarding_completed_user-1', 'true');
    vi.mocked(api.getToken).mockReturnValue('valid-token-123');
    vi.mocked(api.getProfile).mockResolvedValue({
      id: 'user-1',
      name: 'Test Candidate',
      headline: 'Software Engineer',
      skills: [{ name: 'TypeScript', years: 5 }],
      targetTitles: ['Backend Engineer'],
    } as any);

    render(<App />);

    const docsLink = await screen.findByRole('link', { name: /API Docs/i });
    expect(docsLink).toHaveAttribute('href', '/docs');
    expect(screen.getByRole('button', { name: /^EN\b/i })).toBeInTheDocument();
  });
});
