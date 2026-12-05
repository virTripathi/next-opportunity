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
    getOutreachQueue: vi.fn().mockResolvedValue({
      gmailConnected: false,
      gmailEmail: null,
      syncState: null,
      morningCampaigns: [],
      readyForReferral: [],
      needsReview: [],
      targets: [],
      connections: [],
    }),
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

describe('App Component & Centralized Navigation', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.pushState(null, '', '/');
    vi.clearAllMocks();
    vi.mocked(api.getToken).mockReturnValue(null);
  });

  it('renders clean sign-in screen without promotional copy when unauthenticated', async () => {
    render(<App />);

    expect(await screen.findByRole('heading', { name: /Sign in/i })).toBeInTheDocument();
    expect(
      screen.queryByText(/Local-first zero-leakage job discovery platform/i),
    ).not.toBeInTheDocument();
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

  it('hides Navbar and footer during first-run setup and restores 4 concise tabs when skipped', async () => {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'admin' }),
    );
    vi.mocked(api.getToken).mockReturnValue('valid-token-123');
    vi.mocked(api.getProfile).mockResolvedValue({
      id: 'user-1',
      name: 'Candidate',
      skills: [],
      targetTitles: [],
      documents: [],
    } as any);

    render(<App />);

    expect(await screen.findByText(/Add your resume/i)).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Skip for now/i }));

    expect(await screen.findByRole('button', { name: /^Jobs$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Tracker/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Outreach$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Profile$/i })).toBeInTheDocument();
    expect(screen.queryByText('Explore Opportunities')).not.toBeInTheDocument();
    expect(screen.queryByText('CV Intelligence')).not.toBeInTheDocument();
    expect(screen.queryByText('Career Profile')).not.toBeInTheDocument();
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

    expect(await screen.findByRole('button', { name: /^Tracker/i })).toBeInTheDocument();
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

  it('maps legacy /cv-intelligence and /career-profile deep links to centralized Profile tabs', async () => {
    window.history.pushState(null, '', '/career-profile');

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

    expect(await screen.findByRole('tab', { name: /Preferences/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('heading', { name: /Professional Identity/i })).toBeInTheDocument();
  });

  it('uses proxied /docs link in footer without redundant Setup Wizard button', async () => {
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
    expect(screen.queryByRole('button', { name: /Setup Wizard/i })).not.toBeInTheDocument();
  });
});
