import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { GoogleJobRadarView } from '../components/GoogleJobRadarView';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getRankedJobs: vi.fn(),
    triggerSearchRun: vi.fn(),
    processQueue: vi.fn(),
    getStorageAccounts: vi.fn().mockResolvedValue([]),
    createJobWorkspace: vi.fn(),
  },
}));

describe('GoogleJobRadarView full-page navigation and clean card actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
  });

  it('navigates to full-page JobDetailView on View Details and omits Drive Workspace/Local Dossier clutter when Drive is disconnected', async () => {
    const onOpenJobDetail = vi.fn();
    const onApplyJob = vi.fn();

    vi.mocked(api.getRankedJobs).mockResolvedValue([
      {
        id: 'score-1',
        jobId: 'job-1',
        score: 0.25,
        verdict: 'SKIP',
        explanation: 'Complete role and domain mismatch.',
        matchedSkills: [],
        missingSkills: ['DATEV'],
        rankedAt: new Date().toISOString(),
        job: {
          id: 'job-1',
          sourceId: 'arbeitnow',
          sourceJobId: 'datev-1',
          canonicalUrl: 'https://example.com/datev-1',
          company: 'KanzleiWerk GmbH',
          title: 'IT-Berater DATEV',
          description: 'Tax consulting software role in Berlin.',
          location: 'Berlin',
          workMode: 'remote',
          seniority: null,
          rawSalary: null,
        },
      } as any,
    ]);

    const { container } = render(
      <GoogleJobRadarView
        savedJobIds={[]}
        onToggleSaveJob={vi.fn()}
        onApplyJob={onApplyJob}
        onOpenJobDetail={onOpenJobDetail}
      />,
    );

    expect(await screen.findByText('IT-Berater DATEV')).toBeInTheDocument();
    expect(screen.queryByText(/zero data leakage/i)).not.toBeInTheDocument();
    expect(screen.queryByText('AI Match')).not.toBeInTheDocument();
    expect(screen.queryByText('MATCH ANALYSIS')).not.toBeInTheDocument();
    expect(screen.queryByText(/Drive Workspace/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Local Dossier/i)).not.toBeInTheDocument();
    expect(container.querySelector('.abril-fatface-regular')).toBeNull();
    expect(screen.getByRole('textbox', { name: /search/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /view details/i }));
    expect(onOpenJobDetail).toHaveBeenCalledWith('job-1');

    fireEvent.click(screen.getByRole('button', { name: /^Apply/i }));
    expect(onApplyJob).toHaveBeenCalledWith(expect.objectContaining({ id: 'job-1' }));
  });

  it('auto-triggers initial job search when autoTriggerSearch is enabled and surfaces real search errors', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue([]);
    vi.mocked(api.triggerSearchRun).mockRejectedValue(new Error('Connector timeout'));
    const onAutoTriggerConsumed = vi.fn();

    render(
      <GoogleJobRadarView
        savedJobIds={[]}
        onToggleSaveJob={vi.fn()}
        autoTriggerSearch={true}
        onAutoTriggerConsumed={onAutoTriggerConsumed}
      />,
    );

    await waitFor(() => {
      expect(api.triggerSearchRun).toHaveBeenCalledTimes(1);
      expect(onAutoTriggerConsumed).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText(/Connector timeout/i)).toBeInTheDocument();
  });
});
