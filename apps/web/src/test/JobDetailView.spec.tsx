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
      reportData: {
        headline: 'Focus on backend throughput and distributed reliability.',
        blockers: [],
        roleOverview: {
          summary: 'Core platform infrastructure role.',
          location: 'Remote',
          workArrangement: 'Remote',
          compensation: '$170,000 - $200,000',
        },
        dimensions: [
          { name: 'Skills Fit', score: 9.0, summary: 'Strong TypeScript and PostgreSQL overlap.' },
        ],
        strongestMatches: ['Owned distributed backend services'],
        gapsAndRisks: ['Limited Kubernetes experience'],
        compensationTakeaway: null,
        talkingPoints: ['Highlight platform reliability metrics'],
        nextSteps: ['Submit tailored pitch'],
      },
      scoredAt: new Date().toISOString(),
      job: {} as any,
    },
    application: null,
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
    expect(
      screen.getByText(/Focus on backend throughput and distributed reliability\./i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Draft tailored pitch/i }));
    expect(
      await screen.findByText('Bespoke pitch highlighting distributed systems impact.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Apply Externally/i }));
    expect(onApplyJob).toHaveBeenCalledWith(expect.objectContaining({ id: 'job-1' }));
  });

  it('omits Drive dossier and .md download controls from the right rail', async () => {
    render(
      <JobDetailView
        jobId="job-1"
        onBack={vi.fn()}
        onApplyJob={vi.fn()}
        onNavigateConnections={vi.fn()}
      />,
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Staff Platform Engineer' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Download Brief/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save Dossier/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Connect Google Drive/i })).not.toBeInTheDocument();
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
