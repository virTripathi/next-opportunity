import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { GoogleJobRadarView } from '../components/GoogleJobRadarView';
import { LanguageProvider } from '../i18n/LanguageContext';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getRankedJobs: vi.fn(),
    triggerSearchRun: vi.fn(),
    processQueue: vi.fn(),
    createJobWorkspace: vi.fn(),
  },
}));

describe('GoogleJobRadarView & JobDetailModal integrity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('passes real explanation and omits synthetic salary, seniority, responsibilities, benefits, and marketing claims', async () => {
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

    render(
      <LanguageProvider>
        <GoogleJobRadarView savedJobIds={[]} onToggleSaveJob={vi.fn()} />
      </LanguageProvider>,
    );

    expect(await screen.findByText('IT-Berater DATEV')).toBeInTheDocument();
    expect(screen.queryByText(/zero data leakage/i)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /search/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /view details/i }));

    await waitFor(() => {
      expect(screen.getByText('Why this fits your profile')).toBeInTheDocument();
    });

    // Explanation is shown inside modal (appears in card + modal)
    expect(screen.getAllByText('Complete role and domain mismatch.').length).toBeGreaterThanOrEqual(
      2,
    );
    // Synthetic fallbacks must NOT appear
    expect(screen.queryByText('$130,000 - $185,000')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Design, build, and optimize core distributed backend services/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Comprehensive health, dental, and vision insurance/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Zero-Leakage Guarantee/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Senior')).not.toBeInTheDocument();
  });
});
