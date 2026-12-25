import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { OutreachHubView } from '../components/OutreachHubView';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getOutreachQueue: vi.fn(),
    setOutreachOpenAiConsent: vi.fn(),
    getApplications: vi.fn(),
    runMorningOutreach: vi.fn(),
    runEveningOutreach: vi.fn(),
    getGmailAuthUrl: vi.fn(),
    disconnectGmail: vi.fn(),
    updateOutreachTarget: vi.fn(),
  },
}));

describe('OutreachHubView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Gmail connection status, morning campaigns, and ready referrals', async () => {
    (api.getOutreachQueue as any).mockResolvedValue({
      gmailConnected: true,
      gmailEmail: 'alex@gmail.com',
      syncState: {
        lastMorningRunAt: '2026-11-29T08:00:00.000Z',
        lastEveningRunAt: '2026-11-29T17:00:00.000Z',
        lastMorningStatus: 'success',
        lastEveningStatus: 'success',
        lastMorningError: null,
        lastEveningError: null,
        lastSyncedEmailAt: null,
        updatedAt: null,
      },
      morningCampaigns: [
        {
          id: 'camp-1',
          userId: 'u1',
          jobApplicationId: 'app-1',
          externalJobId: 'REQ-100',
          searchUrls: {
            linkedin: {
              engineer: 'https://linkedin.com/eng',
              em: 'https://linkedin.com/em',
              recruiter: 'https://linkedin.com/rec',
            },
            x: {
              engineer: 'https://x.com/eng',
              em: 'https://x.com/em',
              recruiter: 'https://x.com/rec',
            },
          },
          genericConnectDraft: 'Hi, applied for Backend Engineer at Stripe.',
          genericXDraft: null,
          batchDate: '2026-11-29',
          notifiedAt: null,
          createdAt: '2026-11-29T08:00:00.000Z',
          updatedAt: '2026-11-29T08:00:00.000Z',
          job: { company: 'Stripe', title: 'Backend Engineer' },
          knownConnections: [
            {
              id: 'conn-1',
              userId: 'u1',
              platform: 'linkedin',
              profileUrl: 'https://www.linkedin.com/in/priya-stripe',
              externalHandle: 'priya-stripe',
              fullName: 'Priya Nair',
              headline: 'Staff Engineer at Stripe',
              company: 'Stripe',
              lastSeenAt: '2026-11-29T07:00:00.000Z',
              createdAt: '2026-11-29T07:00:00.000Z',
              updatedAt: '2026-11-29T07:00:00.000Z',
            },
          ],
        },
      ],
      readyForReferral: [
        {
          id: 'target-1',
          userId: 'u1',
          campaignId: 'camp-1',
          jobApplicationId: 'app-1',
          platform: 'linkedin',
          profileUrl: 'https://www.linkedin.com/in/manish-sharma',
          externalHandle: 'manish-sharma',
          fullName: 'Manish Sharma',
          normalizedName: 'manish sharma',
          headline: 'Software Engineer at Stripe',
          company: 'Stripe',
          roleTitle: 'Backend Engineer',
          persona: 'engineer',
          email: null,
          status: 'CONNECTED',
          matchConfidence: 'exact',
          connectNoteDraft: null,
          xOutreachDraft: null,
          referralDraft:
            'Hi Manish, thanks for connecting! Could you refer me for Backend Engineer?',
          gmailThreadId: null,
          lastError: null,
          connectSentAt: null,
          connectedAt: '2026-11-29T17:00:00.000Z',
          referralNotifiedAt: null,
          referralSentAt: null,
          repliedAt: null,
          createdAt: '2026-11-29T17:00:00.000Z',
          updatedAt: '2026-11-29T17:00:00.000Z',
          jobApplication: {
            id: 'app-1',
            status: 'APPLIED',
            appliedAt: '2026-11-29T08:00:00.000Z',
            job: { company: 'Stripe', title: 'Backend Engineer' },
          },
        },
      ],
      needsReview: [],
      targets: [],
      connections: [
        {
          id: 'conn-1',
          userId: 'u1',
          platform: 'linkedin',
          profileUrl: 'https://www.linkedin.com/in/priya-stripe',
          externalHandle: 'priya-stripe',
          fullName: 'Priya Nair',
          headline: 'Staff Engineer at Stripe',
          company: 'Stripe',
          lastSeenAt: '2026-11-29T07:00:00.000Z',
          createdAt: '2026-11-29T07:00:00.000Z',
          updatedAt: '2026-11-29T07:00:00.000Z',
        },
      ],
    });
    (api.getApplications as any).mockResolvedValue([]);

    render(<OutreachHubView />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Reconnect Gmail' })).toBeTruthy();
      expect(screen.getByText(/Connected \(alex@gmail\.com\)/)).toBeTruthy();
      expect(screen.getByText('Manish Sharma')).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Morning Queue \(1\)/));
    await waitFor(() => {
      expect(screen.getByText(/Stripe — Backend Engineer/)).toBeTruthy();
      expect(screen.getByText(/Priya Nair/)).toBeTruthy();
    });

    fireEvent.click(screen.getByText(/Connections \(1\)/));
    await waitFor(() => {
      expect(screen.getByText('Staff Engineer at Stripe')).toBeTruthy();
    });
  });

  it('surfaces real API errors truthfully without fake fallback data', async () => {
    (api.getOutreachQueue as any).mockRejectedValue(new Error('Gmail OAuth expired'));
    (api.getApplications as any).mockResolvedValue([]);

    render(<OutreachHubView />);

    await waitFor(() => {
      expect(screen.getByText('Gmail OAuth expired')).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: /refresh outreach/i })).toBeInTheDocument();
  });

  it('defaults outreach fallback to off and shows only confirmed changes', async () => {
    (api.getOutreachQueue as any).mockResolvedValue({
      outreachOpenAiAllowed: false,
      gmailConnected: true,
      gmailEmail: 'alex@example.org',
      morningCampaigns: [],
      readyForReferral: [],
      needsReview: [],
      targets: [],
      connections: [],
    });
    (api.getApplications as any).mockResolvedValue([]);
    vi.mocked(api.setOutreachOpenAiConsent)
      .mockResolvedValueOnce({ allowed: true })
      .mockRejectedValueOnce(new Error('Could not save consent'));
    render(<OutreachHubView />);
    const checkbox = await screen.findByRole('checkbox', { name: /Allow Runglane to send/i });
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    await waitFor(() => expect(checkbox).toBeChecked());
    expect(api.setOutreachOpenAiConsent).toHaveBeenCalledWith(true);
    fireEvent.click(checkbox);
    expect(await screen.findByText('Could not save consent')).toBeInTheDocument();
    expect(checkbox).toBeChecked();
  });

  it('hides stale Gmail sync errors when Gmail is disconnected', async () => {
    (api.getOutreachQueue as any).mockResolvedValue({
      gmailConnected: false,
      gmailEmail: null,
      syncState: {
        lastMorningRunAt: null,
        lastEveningRunAt: '2026-12-06T02:00:17.000Z',
        lastMorningStatus: 'idle',
        lastEveningStatus: 'failed',
        lastMorningError: null,
        lastEveningError: '[Gmail-API] request failed with status 403',
        lastSyncedEmailAt: null,
        updatedAt: null,
      },
      morningCampaigns: [],
      readyForReferral: [],
      needsReview: [],
      targets: [],
      connections: [],
    });
    (api.getApplications as any).mockResolvedValue([]);

    render(<OutreachHubView />);

    expect(await screen.findByText(/Not Connected/i)).toBeInTheDocument();
    expect(screen.queryByText(/request failed with status 403/i)).not.toBeInTheDocument();
  });

  it('rejects non-HTTP(S) Gmail OAuth redirect URLs without navigating', async () => {
    const hrefSetter = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        origin: 'http://localhost:5173',
        get href() {
          return 'http://localhost:5173/outreach';
        },
        set href(val: string) {
          hrefSetter(val);
        },
      },
    });

    try {
      (api.getOutreachQueue as any).mockResolvedValue({
        gmailConnected: false,
        gmailEmail: null,
        syncState: null,
        morningCampaigns: [],
        readyForReferral: [],
        needsReview: [],
        targets: [],
        connections: [],
      });
      (api.getApplications as any).mockResolvedValue([]);
      (api.getGmailAuthUrl as any).mockResolvedValue({ url: 'javascript:alert(1)' });

      render(<OutreachHubView />);
      const connectBtn = await screen.findByRole('button', { name: /Connect Gmail/i });
      fireEvent.click(connectBtn);

      expect(await screen.findByText(/unsafe|invalid.*redirect|OAuth/i)).toBeInTheDocument();
      expect(hrefSetter).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
