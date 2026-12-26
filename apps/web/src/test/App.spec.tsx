import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent, within, waitFor } from '@testing-library/react';
import App from '../App';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getOnboardingReadiness: vi.fn().mockResolvedValue({
      hasProfileCriteria: false,
      hasCvDocument: false,
      skillsCount: 0,
      targetTitlesCount: 0,
      freeCvExtractionAvailable: true,
      serverLlmConfigured: true,
      serverFallbackRanking: false,
    }),
    getAuthStatus: vi.fn().mockResolvedValue({
      edition: 'community',
      registrationAllowed: false,
      hasAdmin: true,
      userCount: 1,
    }),
    getProfile: vi.fn().mockResolvedValue(null),
    getApplications: vi.fn().mockResolvedValue([]),
    trackApplication: vi.fn().mockResolvedValue({
      id: 'app-1',
      userId: 'user-1',
      jobId: 'job-1',
      status: 'VIEWED',
      appliedAt: null,
      notes: null,
    }),
    getRankedJobs: vi.fn().mockResolvedValue({
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
      hasMore: false,
    }),
    getRankedJobFacets: vi.fn().mockResolvedValue({
      total: 0,
      minScore: { '0.6': 0, '0.7': 0, '0.8': 0, '0.9': 0 },
      workModes: { remote: 0, hybrid: 0, onsite: 0 },
      seniority: { entry: 0, mid: 0, senior: 0, lead: 0 },
      postedWithin: { '24h': 0, '7d': 0, '30d': 0 },
      confirmedSponsor: 0,
    }),
    getJobDetail: vi.fn(),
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
    register: vi.fn(),
    verifyEmail: vi.fn(),
    getToken: vi.fn().mockReturnValue(null),
    setOnUnauthorized: vi.fn(),
    refreshTokens: vi.fn().mockResolvedValue({ accessToken: 'valid-token-123' }),
    logout: vi.fn().mockResolvedValue(undefined),
    createExtensionHandoffCode: vi.fn().mockResolvedValue({
      code: 'c'.repeat(64),
      expiresAt: '2026-12-07T12:00:00.000Z',
    }),
  },
}));

describe('App Component & Centralized Navigation', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.cookie = 'no_session=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    window.history.pushState(null, '', '/');
    vi.clearAllMocks();
    vi.mocked(api.getToken).mockReturnValue(null);
    vi.mocked(api.refreshTokens).mockRejectedValue(new Error('No session cookie'));
  });

  it('connects once after an extension signup is verified in a fresh tab', async () => {
    const binding = 'b'.repeat(64);
    const user = { id: 'beta', role: 'user', email: 'beta@example.com' };
    const sendMessage = vi.fn(
      (_id: string, message: { type: string }, callback: (res: unknown) => void) => {
        callback({
          success: true,
          data: message.type === 'PING_EXTENSION' ? { installed: true } : user,
        });
      },
    );
    vi.stubGlobal('chrome', { runtime: { sendMessage } });
    try {
      vi.mocked(api.getAuthStatus).mockResolvedValueOnce({
        edition: 'pro',
        hostedBeta: true,
        hasAdmin: true,
        userCount: 1,
        registrationAllowed: true,
      });
      vi.mocked(api.register).mockResolvedValueOnce({ verificationRequired: true, binding });
      window.history.replaceState(null, '', '/register?connect_extension=1');
      const original = render(<App />);
      await screen.findByText('Verify email');
      for (const [label, value] of [
        ['Full name', 'Beta Tester'],
        ['Email address', user.email],
        ['Password', 'unique long phrase'],
        ['Confirm password', 'unique long phrase'],
      ]) {
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      }
      fireEvent.click(screen.getByText('Verify email'));
      expect(await screen.findByText('Check your inbox')).toBeVisible();
      expect(sessionStorage.getItem('no_connect_extension_intent')).toBeNull();
      original.unmount();
      sessionStorage.clear();
      const token = 'a'.repeat(64);
      window.history.replaceState(null, '', '/verify-email#' + token);
      vi.mocked(api.verifyEmail).mockImplementationOnce(async () => {
        vi.mocked(api.getToken).mockReturnValue('verified');
        return { accessToken: 'verified', user };
      });
      render(<App />);
      expect(api.createExtensionHandoffCode).not.toHaveBeenCalled();
      fireEvent.click(await screen.findByText('Confirm registration'));
      await waitFor(() =>
        expect(sendMessage).toHaveBeenCalledWith(
          expect.any(String),
          { type: 'CONNECT_EXTENSION_WITH_CODE', code: 'c'.repeat(64) },
          expect.any(Function),
        ),
      );
      expect(api.verifyEmail).toHaveBeenCalledWith(expect.objectContaining({ token, binding }));
      expect(api.createExtensionHandoffCode).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('runglane-verification')).toBeNull();
      expect(sessionStorage.getItem('no_connect_extension_intent')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders the Runglane landing page when unauthenticated', async () => {
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Runglane' })).toBeInTheDocument();
    expect(
      screen.queryByText(/Local-first zero-leakage job discovery platform/i),
    ).not.toBeInTheDocument();
  });

  it('displays session expired message when auth:unauthorized event is dispatched', async () => {
    render(<App />);

    sessionStorage.setItem('no_pending_apply_confirm', 'previous account');
    act(() => {
      window.dispatchEvent(new Event('auth:unauthorized'));
    });
    expect(sessionStorage.getItem('no_pending_apply_confirm')).toBeNull();

    expect(
      await screen.findByText(/Authentication credentials expired\. Please sign in again\./i),
    ).toBeInTheDocument();
  });

  it('hides Navbar and footer during first-run setup and restores 3 concise workflow tabs when skipped', async () => {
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

    const nav = await screen.findByRole('navigation');
    expect(within(nav).getByRole('button', { name: /^Jobs$/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Tracker/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Outreach$/i })).toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /^Profile$/i })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /^EN\b/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Explore Opportunities')).not.toBeInTheDocument();
    expect(screen.queryByText('CV Intelligence')).not.toBeInTheDocument();
    expect(screen.queryByText('Career Profile')).not.toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /test/i }));
    expect(screen.queryByText(/Signed in as/i)).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Profile$/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Dark Mode|Light Mode/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Log Out/i })).toBeInTheDocument();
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

  it('recovers session from HttpOnly refresh cookie when no_session hint cookie is present even without localStorage no_user', async () => {
    localStorage.removeItem('no_user');
    document.cookie = 'no_session=1; path=/';
    localStorage.setItem('no_onboarding_completed_user-1', 'true');
    vi.mocked(api.getToken).mockReturnValue(null);
    vi.mocked(api.refreshTokens).mockImplementation(async () => {
      vi.mocked(api.getToken).mockReturnValue('hydrated-cookie-token');
      return {
        accessToken: 'hydrated-cookie-token',
        user: { id: 'user-1', email: 'test@example.com', role: 'admin', name: 'Test Candidate' },
      } as any;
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
    expect(JSON.parse(localStorage.getItem('no_user') || '{}').email).toBe('test@example.com');
  });

  it('skips POST /auth/refresh on clean unauthenticated cold boot when neither no_user nor no_session exists', async () => {
    localStorage.removeItem('no_user');
    vi.mocked(api.getToken).mockReturnValue(null);

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Runglane' })).toBeInTheDocument();
    expect(api.refreshTokens).not.toHaveBeenCalled();
  });

  it('surfaces non-401 profile fetch failures in an alert banner with retry instead of swallowing errors', async () => {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', role: 'admin' }),
    );
    localStorage.setItem('no_onboarding_completed_user-1', 'true');
    vi.mocked(api.getToken).mockReturnValue('valid-token-123');
    vi.mocked(api.getProfile).mockRejectedValueOnce(new Error('Database connection failed'));

    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Database connection failed/i);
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

  it('omits Signed in as, API Docs link, Language button, and Setup Wizard from footer/navbar', async () => {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', name: 'Virat', role: 'admin' }),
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

    await screen.findByRole('button', { name: /^Jobs$/i });
    expect(screen.queryByRole('link', { name: /API Docs/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Signed in as/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^EN\b/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Setup Wizard/i })).not.toBeInTheDocument();
  });

  function prepareApplyJob() {
    localStorage.setItem(
      'no_user',
      JSON.stringify({ id: 'user-1', email: 'test@example.com', name: 'Virat', role: 'admin' }),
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
    vi.mocked(api.getRankedJobs).mockResolvedValue({
      items: [
        {
          id: 'score-1',
          jobId: 'job-1',
          score: 0.91,
          verdict: 'PRIORITIZE',
          explanation: 'Strong backend match.',
          matchedSkills: ['TypeScript'],
          missingSkills: [],
          scoredAt: new Date().toISOString(),
          job: {
            id: 'job-1',
            company: 'Acme',
            title: 'Staff Backend Engineer',
            canonicalUrl: 'https://acme.com/jobs/1',
            location: 'Remote',
            workMode: 'remote',
          },
        } as any,
      ],
      total: 1,
      limit: 20,
      offset: 0,
      hasMore: false,
    });
  }

  it('does not arm an application prompt for an invalid destination', async () => {
    prepareApplyJob();
    const page = await api.getRankedJobs({ limit: 20, offset: 0 });
    vi.mocked(api.getRankedJobs).mockResolvedValue({
      ...page,
      items: [
        { ...page.items[0], job: { ...page.items[0].job!, canonicalUrl: 'javascript:void(0)' } },
      ],
    });
    render(<App />);
    await screen.findByText('Staff Backend Engineer');
    const apply = screen.queryByRole('button', { name: /^Apply/i });
    if (apply) fireEvent.click(apply);
    expect(api.trackApplication).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('no_pending_apply_confirm')).toBeNull();
  });

  it('clears pending application state at logout', async () => {
    prepareApplyJob();
    render(<App />);
    const nav = await screen.findByRole('navigation');
    sessionStorage.setItem('no_pending_apply_confirm', 'old intent');
    fireEvent.click(within(nav).getByRole('button', { name: /Virat/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Log Out/i }));
    await waitFor(() => expect(sessionStorage.getItem('no_pending_apply_confirm')).toBeNull());
  });

  it('marks clicked Apply role as VIEWED and prompts optionally upon window focus return', async () => {
    prepareApplyJob();
    const click = vi.fn();
    const tab = { opener: window, document: { createElement: () => ({ click }) } };
    const openSpy = vi
      .spyOn(window, 'open')
      .mockReturnValue(tab as unknown as Window)
      .mockReturnValueOnce(null);

    render(<App />);

    const applyBtn = await screen.findByRole('button', { name: /^Apply/i });
    sessionStorage.setItem(
      'no_pending_apply_confirm',
      JSON.stringify({ userId: 'other', title: 'Private title', jobId: 'other-job' }),
    );
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(screen.queryByText(/Private title/)).toBeNull();
    expect(sessionStorage.getItem('no_pending_apply_confirm')).toBeNull();
    fireEvent.click(applyBtn);
    expect(screen.getByRole('link', { name: 'Open application' })).toHaveAttribute(
      'href',
      'https://acme.com/jobs/1',
    );
    expect(api.trackApplication).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('no_pending_apply_confirm')).toBeNull();
    fireEvent.click(applyBtn);
    expect(tab.opener).toBeNull();
    expect(click).toHaveBeenCalledOnce();

    expect(api.trackApplication).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'job-1', status: 'VIEWED' }),
    );

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(
      await screen.findByText(/Did you finish applying to Staff Backend Engineer at Acme\?/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Yes, mark Applied/i }));

    expect(api.trackApplication).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'job-1', status: 'APPLIED' }),
    );
    openSpy.mockRestore();
  });

  it('renders /extension download page publicly without requiring authentication', async () => {
    window.history.pushState(null, '', '/extension');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        variant: 'local',
        version: '1.0.0',
        extensionId: 'bdkbkphbladciffajpifhehagajcglpi',
        apiOrigin: 'http://localhost:3000',
        sizeBytes: 98000,
        builtAt: '2026-12-07T10:00:00.000Z',
      }),
    } as Response);

    render(<App />);

    expect(await screen.findByRole('heading', { name: /Chrome Extension/i })).toBeInTheDocument();
    const downloadLink = await screen.findByRole('link', { name: /Download Extension/i });
    expect(downloadLink).toHaveAttribute('href', '/downloads/runglane-extension-local.zip');
    expect(fetchSpy).toHaveBeenCalledWith('/downloads/extension-meta-local.json', {
      cache: 'no-store',
    });
    expect(
      screen.getByRole('button', { name: /Sign in to connect extension/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sign in to connect extension/i }));
    expect(await screen.findByRole('heading', { name: /Sign in/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /Download Chrome Extension/i }));
    expect(await screen.findByRole('heading', { name: /Chrome Extension/i })).toBeInTheDocument();

    fetchSpy.mockRestore();
  });
});
