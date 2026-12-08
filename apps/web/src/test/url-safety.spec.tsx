import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { JobDetailView } from '../components/JobDetailView';
import { ApplicationTrackerView } from '../components/ApplicationTrackerView';
import { ProfileConnectionsTab } from '../components/profile/ProfileConnectionsTab';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getJobDetail: vi.fn(),
    getStorageAccounts: vi.fn(),
    getOutreachQueue: vi.fn(),
    getGoogleAuthUrl: vi.fn(),
    tailorPitch: vi.fn(),
    trackApplication: vi.fn(),
    updateApplication: vi.fn(),
    deleteApplication: vi.fn(),
    createJobWorkspace: vi.fn(),
    getApplications: vi.fn(),
  },
}));

describe('Web URL sanitization (javascript:/file: prevention)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
  });

  it('does not render javascript: or file: links in JobDetailView', async () => {
    vi.mocked(api.getJobDetail).mockResolvedValue({
      job: {
        id: 'job-xss',
        sourceId: 'remotive',
        sourceJobId: 'xss-1',
        deduplicationKey: 'k-xss',
        title: 'Staff Engineer',
        company: 'Acme',
        location: 'Remote',
        workMode: 'remote',
        employmentType: 'full_time',
        seniority: 'senior',
        description: 'Secure engineering work',
        canonicalUrl: 'javascript:alert(1)',
        applyUrl: 'javascript:alert(1)',
        postedAt: null,
        firstSeenAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      ranking: {
        id: 'score-xss',
        jobId: 'job-xss',
        userId: 'u1',
        score: 0.9,
        coarseScore: 0.9,
        verdict: 'PRIORITIZE',
        explanation: 'Strong alignment',
        matchedSkills: ['TypeScript'],
        missingSkills: [],
        rankingVersion: 'v1',
        reportMarkdown: '# Strategy',
        reportWebViewUrl: 'javascript:alert(document.cookie)',
        scoredAt: new Date().toISOString(),
        job: {} as any,
      },
      application: null,
      workspace: null,
    });

    render(
      <JobDetailView
        jobId="job-xss"
        onBack={vi.fn()}
        onApplyJob={vi.fn()}
        onNavigateConnections={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Staff Engineer' }),
    ).toBeInTheDocument();

    const links = Array.from(document.querySelectorAll('a'));
    for (const a of links) {
      expect(a.getAttribute('href') || '').not.toMatch(/^javascript:/i);
      expect(a.getAttribute('href') || '').not.toMatch(/^file:/i);
    }
    expect(screen.queryByRole('link', { name: /Open Report in Drive/i })).not.toBeInTheDocument();
  });

  it('does not render javascript: or file: external links in ApplicationTrackerView', async () => {
    vi.mocked(api.getApplications).mockResolvedValue([
      {
        id: 'app-xss',
        userId: 'u1',
        jobId: 'job-xss',
        status: 'SAVED',
        notes: 'Test',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        job: {
          id: 'job-xss',
          title: 'Malicious Job',
          company: 'EvilCo',
          location: 'Remote',
          workMode: 'remote',
          seniority: 'senior',
          canonicalUrl: 'file:///etc/passwd',
          applyUrl: 'javascript:alert(1)',
        },
      },
    ] as any);

    render(<ApplicationTrackerView />);
    expect(await screen.findByText('Malicious Job')).toBeInTheDocument();

    const links = Array.from(document.querySelectorAll('a'));
    for (const a of links) {
      expect(a.getAttribute('href') || '').not.toMatch(/^javascript:/i);
      expect(a.getAttribute('href') || '').not.toMatch(/^file:/i);
    }
    expect(screen.queryByTitle(/open original job posting/i)).not.toBeInTheDocument();
  });

  it('rejects non-HTTP(S) Google Drive OAuth redirect URLs in ProfileConnectionsTab', async () => {
    vi.mocked(api.getOutreachQueue).mockResolvedValue({
      gmailConnected: false,
      gmailEmail: null,
      syncState: null,
      morningCampaigns: [],
      readyForReferral: [],
      needsReview: [],
      targets: [],
      connections: [],
    } as any);
    vi.mocked(api.getGoogleAuthUrl).mockResolvedValue({ url: 'javascript:alert(1)' });

    const hrefSetter = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        origin: 'http://localhost:5173',
        search: '',
        get href() {
          return 'http://localhost:5173/profile?tab=connections';
        },
        set href(val: string) {
          hrefSetter(val);
        },
      },
    });

    try {
      render(<ProfileConnectionsTab />);
      const connectBtn = await screen.findByRole('button', { name: /Connect Drive/i });
      fireEvent.click(connectBtn);

      expect(await screen.findByRole('alert')).toHaveTextContent(/unsafe|invalid.*redirect|OAuth/i);
      expect(hrefSetter).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });
});
