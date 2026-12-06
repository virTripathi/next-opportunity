import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { JobDetailView } from '../components/JobDetailView';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getJobDetail: vi.fn(),
    getStorageAccounts: vi.fn(),
    tailorPitch: vi.fn(),
    trackApplication: vi.fn(),
    updateApplication: vi.fn(),
    deleteApplication: vi.fn(),
    createJobWorkspace: vi.fn(),
    rerankJob: vi.fn(),
  },
}));

describe('JobDetailView (Full-Screen Job Detail Page)', () => {
  const baseDetail = {
    job: {
      id: 'job-1',
      sourceId: 'remotive',
      sourceJobId: 'ext-1',
      deduplicationKey: 'k1',
      canonicalUrl: 'https://acme.com/jobs/1',
      applyUrl: 'https://acme.com/jobs/1/apply',
      rawSalary: '$170,000 - $200,000',
      company: 'Acme Corp',
      title: 'Staff Platform Engineer',
      description: 'Own distributed backend reliability.',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'lead',
      postedAt: null,
      firstSeenAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    ranking: {
      id: 'score-1',
      jobId: 'job-1',
      userId: 'user-1',
      score: 0.88,
      coarseScore: 0.84,
      verdict: 'PRIORITIZE',
      explanation: 'Strong Distributed Systems and TypeScript fit.',
      matchedSkills: ['TypeScript', 'PostgreSQL'],
      missingSkills: ['Kubernetes'],
      rankingVersion: 'v1',
      reportMarkdown: '# Fit Strategy\nFocus on backend throughput.',
      scoredAt: new Date().toISOString(),
      job: {} as any,
    },
    application: null,
    workspace: null,
  } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getJobDetail).mockResolvedValue(baseDetail);
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
  });

  it('renders hydrated job detail, fit rationale, strategy report, and on-demand pitch drafting', async () => {
    vi.mocked(api.tailorPitch).mockResolvedValue({
      jobId: 'job-1',
      pitchMarkdown: 'Bespoke pitch highlighting distributed systems impact.',
      keyStrengths: ['TypeScript'],
    });

    const onApplyJob = vi.fn();
    render(
      <JobDetailView
        jobId="job-1"
        fromTab="radar"
        onBack={vi.fn()}
        onApplyJob={onApplyJob}
        onNavigateConnections={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Staff Platform Engineer' }),
    ).toBeInTheDocument();
    expect(screen.getByText('88% Match')).toBeInTheDocument();
    expect(screen.getByText('Strong Distributed Systems and TypeScript fit.')).toBeInTheDocument();
    expect(screen.getByText(/Focus on backend throughput\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Draft tailored pitch/i }));
    expect(
      await screen.findByText('Bespoke pitch highlighting distributed systems impact.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Apply Externally/i }));
    expect(onApplyJob).toHaveBeenCalledWith(expect.objectContaining({ id: 'job-1' }));
  });

  it('shows Connect Google Drive & Download Brief when Drive is not connected, and Save to Drive when connected', async () => {
    const onNavigateConnections = vi.fn();
    const { rerender } = render(
      <JobDetailView
        jobId="job-1"
        onBack={vi.fn()}
        onApplyJob={vi.fn()}
        onNavigateConnections={onNavigateConnections}
      />,
    );

    expect(
      await screen.findByRole('button', { name: /Download Brief \(\.md\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect Google Drive/i })).toBeInTheDocument();
    expect(screen.queryByText(/Local Dossier/i)).not.toBeInTheDocument();

    vi.mocked(api.getStorageAccounts).mockResolvedValue([
      { id: 'acc-1', provider: 'google_drive', accountIdentifier: 'user@gmail.com' },
    ]);
    vi.mocked(api.createJobWorkspace).mockResolvedValue({
      status: 'created',
      storageProvider: 'google_drive',
      folderName: 'Acme_Corp - Staff_Platform_Engineer',
      webViewUrl: 'https://drive.google.com/drive/folders/folder-123',
      files: [{ name: 'job_overview.md', url: 'https://drive.google.com/file/d/1/view' }],
    });

    rerender(
      <JobDetailView
        jobId="job-1"
        onBack={vi.fn()}
        onApplyJob={vi.fn()}
        onNavigateConnections={onNavigateConnections}
        refreshSignal={1}
      />,
    );

    const driveBtn = await screen.findByRole('button', { name: /Save Dossier to Google Drive/i });
    fireEvent.click(driveBtn);

    await waitFor(() => {
      expect(api.createJobWorkspace).toHaveBeenCalledWith('job-1');
    });
    expect(await screen.findByRole('link', { name: /Open Drive Folder/i })).toHaveAttribute(
      'href',
      'https://drive.google.com/drive/folders/folder-123',
    );
  });

  it('calls api.rerankJob when clicking Re-evaluate Fit and updates rendered match detail', async () => {
    vi.mocked(api.rerankJob).mockResolvedValueOnce({
      ...baseDetail,
      job: {
        ...baseDetail.job,
        workMode: 'hybrid',
        rawSalary: '£65,000 - £145,000',
      },
      ranking: {
        ...baseDetail.ranking,
        score: 0.42,
        verdict: 'SKIP',
        explanation: 'Refreshed fit analysis with grounded Python requirements.',
        matchedSkills: ['Docker'],
        missingSkills: ['Python'],
      },
    });

    render(
      <JobDetailView
        jobId="job-1"
        onBack={vi.fn()}
        onApplyJob={vi.fn()}
        onNavigateConnections={vi.fn()}
      />,
    );

    const rerankBtn = await screen.findByRole('button', { name: /Re-evaluate Fit/i });
    fireEvent.click(rerankBtn);

    await waitFor(() => {
      expect(api.rerankJob).toHaveBeenCalledWith('job-1');
    });
    expect(await screen.findByText('42% Match')).toBeInTheDocument();
    expect(
      screen.getByText('Refreshed fit analysis with grounded Python requirements.'),
    ).toBeInTheDocument();
  });
});
