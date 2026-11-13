import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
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
    getToken: vi.fn().mockReturnValue(null),
    setOnUnauthorized: vi.fn(),
  },
}));

describe('App Component & Authentication Gate', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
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

  it('renders dashboard navigation when authenticated user exists in localStorage', async () => {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'admin' }),
    );
    localStorage.setItem('no_access_token', 'valid-token-123');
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
});
