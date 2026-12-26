import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { GoogleJobRadarView } from '../components/GoogleJobRadarView';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getRankedJobs: vi.fn(),
    getRankedJobFacets: vi.fn(),
    triggerSearchRun: vi.fn(),
    processQueue: vi.fn(),
    getOnboardingReadiness: vi.fn(),
    processUserQueue: vi.fn(),
    getStorageAccounts: vi.fn().mockResolvedValue([]),
  },
}));

const emptyFacets = {
  total: 0,
  minScore: { '0.6': 0, '0.7': 0, '0.8': 0, '0.9': 0 },
  workModes: { remote: 0, hybrid: 0, onsite: 0 },
  seniority: { entry: 0, mid: 0, senior: 0, lead: 0 },
  postedWithin: { '24h': 0, '7d': 0, '30d': 0 },
  confirmedSponsor: 0,
};

describe('GoogleJobRadarView full-page navigation and clean card actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.getRankedJobFacets).mockResolvedValue(emptyFacets);
  });

  const pageOf = (items: any[], total = items.length, offset = 0, limit = 20) => ({
    items,
    total,
    limit,
    offset,
    hasMore: offset + items.length < total,
  });

  it('navigates to full-page JobDetailView on View Details and omits Drive Workspace/Local Dossier clutter when Drive is disconnected', async () => {
    const onOpenJobDetail = vi.fn();
    const onApplyJob = vi.fn();

    vi.mocked(api.getRankedJobs).mockResolvedValue(
      pageOf([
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
        },
      ]) as any,
    );

    const { container } = render(
      <GoogleJobRadarView
        savedJobs={[]}
        onToggleSaveJob={vi.fn()}
        onApplyJob={onApplyJob}
        onOpenJobDetail={onOpenJobDetail}
      />,
    );

    expect(await screen.findByText('IT-Berater DATEV')).toBeInTheDocument();
    const missingChip = screen.getByText('DATEV');
    expect(missingChip).toBeInTheDocument();
    expect(missingChip).not.toHaveTextContent(/^\+/);
    expect(missingChip.style.borderStyle).not.toBe('dashed');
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
    vi.mocked(api.getRankedJobs).mockResolvedValue(pageOf([]));
    vi.mocked(api.triggerSearchRun).mockRejectedValue(new Error('Connector timeout'));
    const onAutoTriggerConsumed = vi.fn();

    render(
      <GoogleJobRadarView
        savedJobs={[]}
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

  const makeJob = (idx: number) => ({
    id: `score-${idx}`,
    jobId: `job-${idx}`,
    score: 0.85,
    verdict: 'PRIORITIZE',
    explanation: 'Strong match',
    matchedSkills: ['TypeScript'],
    missingSkills: [],
    scoredAt: new Date().toISOString(),
    job: {
      id: `job-${idx}`,
      sourceId: 'arbeitnow',
      sourceJobId: `src-${idx}`,
      canonicalUrl: `https://example.com/${idx}`,
      company: idx === 1 ? 'Stripe' : 'Acme',
      title: `Backend Engineer ${idx}`,
      description: 'TypeScript API work',
      location: 'Remote',
      workMode: 'remote',
      seniority: 'senior',
      rawSalary: null,
    },
  });

  it('prevents applying a bookmark to an application already in progress', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue(pageOf([makeJob(1)]) as any);
    const toggle = vi.fn();
    render(
      <GoogleJobRadarView appliedJobIds={['job-1']} savedJobs={[]} onToggleSaveJob={toggle} />,
    );
    const button = await screen.findByTitle('Already in Tracker');
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(toggle).not.toHaveBeenCalled();
  });
  it('shows bookmarks outside the loaded rankings and updates after removal', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue(
      pageOf(
        Array.from({ length: 20 }, (_, i) => makeJob(i)),
        45,
      ) as any,
    );
    const saved = [makeJob(21).job, makeJob(22).job] as any;
    const toggle = vi.fn();
    const { rerender } = render(<GoogleJobRadarView savedJobs={saved} onToggleSaveJob={toggle} />);
    await screen.findByText('Backend Engineer 1');
    fireEvent.click(screen.getByText('Bookmarked (2)'));
    expect(screen.getByText('Backend Engineer 21')).toBeInTheDocument();
    expect(screen.getByText('Backend Engineer 22')).toBeInTheDocument();
    expect(screen.queryByText('Load more')).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByTitle('Remove from bookmarks')[0]);
    expect(toggle).toHaveBeenCalledWith(saved[0]);
    rerender(<GoogleJobRadarView savedJobs={saved.slice(1)} onToggleSaveJob={toggle} />);
    expect(screen.getByText('Bookmarked (1)')).toBeInTheDocument();
    expect(screen.queryByText('Backend Engineer 21')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('All Ranked (45)'));
    expect(screen.getByText('Load more')).toBeInTheDocument();
    expect(api.getRankedJobs).toHaveBeenCalledTimes(1);
  });

  it('uses processUserQueue instead of admin processQueue, separates local filter Enter from remote search, reports accurate summary, and paginates with fixed total count', async () => {
    const firstPage = Array.from({ length: 20 }, (_, i) => makeJob(i + 1));
    const secondPage = [makeJob(21)];

    vi.mocked(api.getRankedJobs)
      .mockResolvedValueOnce(pageOf(firstPage, 21, 0) as any)
      .mockResolvedValueOnce(pageOf(firstPage, 21, 0) as any)
      .mockResolvedValueOnce(pageOf(secondPage, 21, 20) as any);
    vi.mocked(api.triggerSearchRun).mockResolvedValue({
      searchRunId: 'run-1',
      status: 'completed',
      totalDiscovered: 42,
      totalNew: 5,
      totalDuplicate: 37,
      totalFailed: 0,
      sourceResults: [],
    });
    vi.mocked(api.processUserQueue).mockResolvedValue({ status: 'ok', processed: 3 });

    render(
      <GoogleJobRadarView
        savedJobs={[]}
        onToggleSaveJob={vi.fn()}
        userProfile={{
          name: 'Dev',
          targetTitles: ['Backend Engineer', 'Platform Engineer'],
          skills: [{ name: 'TypeScript' }, { name: 'Node.js' }],
        }}
      />,
    );

    expect(await screen.findByText('Backend Engineer 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All Ranked (21)' })).toBeInTheDocument();

    // 1. Pressing Enter in filter input filters locally without triggering remote search
    const filterInput = screen.getByRole('textbox', { name: /search/i });
    fireEvent.change(filterInput, { target: { value: 'Stripe' } });
    fireEvent.keyDown(filterInput, { key: 'Enter', code: 'Enter' });
    expect(api.triggerSearchRun).not.toHaveBeenCalled();
    expect(screen.getByText('Backend Engineer 1')).toBeInTheDocument();
    expect(screen.queryByText('Backend Engineer 2')).not.toBeInTheDocument();

    // 2. Auto-match clears filter and runs search via processUserQueue (never admin processQueue)
    fireEvent.click(screen.getByRole('button', { name: /auto-match profile/i }));
    await waitFor(() => {
      expect(api.triggerSearchRun).toHaveBeenCalledTimes(1);
      expect(api.processUserQueue).toHaveBeenCalledTimes(1);
    });
    expect(api.processQueue).not.toHaveBeenCalled();
    expect((filterInput as HTMLInputElement).value).toBe('');
    expect(await screen.findByText(/42 discovered/i)).toBeInTheDocument();

    // 3. Load more pagination fetches offset=20, appends page 2, and keeps All Ranked (21)
    const loadMoreBtn = screen.getByRole('button', { name: /load more/i });
    fireEvent.click(loadMoreBtn);
    await waitFor(() => {
      expect(api.getRankedJobs).toHaveBeenLastCalledWith({ limit: 20, offset: 20 });
    });
    expect(await screen.findByText('Backend Engineer 21')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All Ranked (21)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();
  });

  it('hides non-eligible sponsorship labels and shows verified eligible badges on radar cards', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue(
      pageOf([
        {
          id: 'score-s1',
          jobId: 'job-s1',
          score: 0.72,
          verdict: 'APPLY',
          explanation: 'Strong backend skills.',
          matchedSkills: ['TypeScript'],
          missingSkills: [],
          feasibility: {
            location: { status: 'matched', detail: 'Matches United Kingdom.' },
            sponsorship: {
              status: 'unconfirmed',
              badgeLabel: 'Register Not Synced (United Kingdom)',
              detail: 'Register not synced yet.',
              jobCountryIso2: 'GB',
              registerCoverage: 'unknown',
              requiresSponsorshipForUser: true,
            },
            locationPenalty: 0,
            sponsorshipPenalty: 0,
          },
          scoredAt: new Date().toISOString(),
          job: {
            id: 'job-s1',
            sourceId: 'arbeitnow',
            sourceJobId: 'uk-1',
            canonicalUrl: 'https://example.com/uk-1',
            company: 'Tiny UK Startup',
            title: 'Backend Engineer',
            description: 'Node.js role',
            location: 'London, UK',
            workMode: 'hybrid',
            seniority: 'senior',
          },
        },
        {
          id: 'score-s2',
          jobId: 'job-s2',
          score: 0.82,
          verdict: 'PRIORITIZE',
          explanation: 'Strong platform skills.',
          matchedSkills: ['TypeScript'],
          missingSkills: [],
          feasibility: {
            location: { status: 'matched', detail: 'Matches United Kingdom.' },
            sponsorship: {
              status: 'verified_active',
              badgeLabel: 'Verified Sponsor · UK Home Office',
              detail: 'Matched in UK Home Office.',
              jobCountryIso2: 'GB',
              registerCoverage: 'active_register',
              requiresSponsorshipForUser: true,
            },
            locationPenalty: 0,
            sponsorshipPenalty: 0,
          },
          scoredAt: new Date().toISOString(),
          job: {
            id: 'job-s2',
            sourceId: 'arbeitnow',
            sourceJobId: 'uk-2',
            canonicalUrl: 'https://example.com/uk-2',
            company: 'Sponsored Co',
            title: 'Platform Engineer',
            description: 'Node.js role',
            location: 'London, UK',
            workMode: 'hybrid',
            seniority: 'senior',
          },
        },
      ]) as any,
    );

    render(<GoogleJobRadarView savedJobs={[]} onToggleSaveJob={vi.fn()} />);

    expect(await screen.findByText('Backend Engineer')).toBeInTheDocument();
    expect(screen.queryByText('Register Not Synced (United Kingdom)')).not.toBeInTheDocument();
    expect(screen.getByText('Verified Sponsor · UK Home Office')).toBeInTheDocument();
    expect(screen.getByText('7.2 / 10')).toBeInTheDocument();
    expect(screen.queryByText('72%')).not.toBeInTheDocument();
  });

  it('uses out-of-10 scores, truthful missing-metadata fallbacks, loading status, and Retry on failed fetch', async () => {
    let rejectFirst!: (err: Error) => void;
    vi.mocked(api.getRankedJobs)
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockResolvedValueOnce(
        pageOf([
          {
            id: 'score-null-meta',
            jobId: 'job-null-meta',
            score: 0.85,
            verdict: 'PRIORITIZE',
            explanation: 'Strong match.',
            matchedSkills: ['TypeScript'],
            missingSkills: [],
            scoredAt: new Date().toISOString(),
            job: {
              id: 'job-null-meta',
              canonicalUrl: 'https://example.com/1',
              company: '',
              title: '',
            },
          },
        ]) as any,
      );

    render(<GoogleJobRadarView savedJobs={[]} onToggleSaveJob={vi.fn()} />);

    expect(screen.getByRole('status')).toHaveTextContent(/Loading ranked jobs/i);
    expect(screen.queryByRole('button', { name: /^Filters/i })).not.toBeInTheDocument();

    rejectFirst(new Error('Network timeout'));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Network timeout/i);

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    expect(await screen.findByText('8.5 / 10')).toBeInTheDocument();
    expect(screen.getByText('Company not specified')).toBeInTheDocument();
    expect(screen.getByText('Untitled role')).toBeInTheDocument();
    expect(screen.queryByText('Technology Company')).not.toBeInTheDocument();
    expect(screen.queryByText('Senior Software Engineer')).not.toBeInTheDocument();
  });

  it.each(['unavailable', 'disabled'] as const)(
    'skips scoring when fallback ranking is %s',
    async (status) => {
      if (status === 'unavailable') {
        vi.mocked(api.getOnboardingReadiness).mockRejectedValueOnce(
          new Error('Readiness unavailable'),
        );
      } else {
        vi.mocked(api.getOnboardingReadiness).mockResolvedValueOnce({
          hasProfileCriteria: true,
          hasCvDocument: true,
          skillsCount: 1,
          targetTitlesCount: 1,
          freeCvExtractionAvailable: false,
          serverLlmConfigured: false,
          serverFallbackRanking: false,
        });
      }
      sessionStorage.setItem('no_byok_skipped_onboarding', 'true');
      vi.mocked(api.getRankedJobs).mockResolvedValue(pageOf([]));
      vi.mocked(api.triggerSearchRun).mockResolvedValue({
        searchRunId: 'run-skip',
        status: 'completed',
        totalDiscovered: 5,
        totalNew: 5,
        totalDuplicate: 0,
        totalFailed: 0,
        sourceResults: [],
      });

      render(
        <GoogleJobRadarView
          savedJobs={[]}
          onToggleSaveJob={vi.fn()}
          autoTriggerSearch={true}
          onAutoTriggerConsumed={vi.fn()}
        />,
      );

      await waitFor(() => {
        expect(api.triggerSearchRun).toHaveBeenCalledTimes(1);
      });
      if (status === 'unavailable') {
        expect(await screen.findByText('Readiness unavailable')).toBeInTheDocument();
        expect(screen.queryByText(/Add an AI key in Profile/i)).not.toBeInTheDocument();
      } else {
        expect(
          await screen.findByText(/Add an AI key in Profile → Connections/i),
        ).toBeInTheDocument();
      }
      expect(api.processUserQueue).not.toHaveBeenCalled();
      sessionStorage.clear();
    },
  );

  it('shows provider errors alongside partial search results', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue(pageOf([]));
    vi.mocked(api.triggerSearchRun).mockResolvedValue({
      searchRunId: 'partial',
      status: 'partial',
      totalDiscovered: 2,
      totalNew: 2,
      totalDuplicate: 0,
      totalFailed: 1,
      sourceResults: [
        {
          sourceId: 'lever',
          status: 'failed',
          discovered: 0,
          newJobs: 0,
          duplicates: 0,
          errorMessage: 'HTTP 429',
        },
      ],
    });
    vi.mocked(api.processUserQueue).mockResolvedValue({ status: 'ok', processed: 2 });
    render(<GoogleJobRadarView savedJobs={[]} onToggleSaveJob={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /auto-match profile/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('lever — HTTP 429');
    expect(screen.getByText(/2 discovered/i)).toBeInTheDocument();
  });

  it('surfaces processUserQueue failures in role="alert" instead of swallowing them', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue(pageOf([]));
    vi.mocked(api.triggerSearchRun).mockResolvedValue({
      searchRunId: 'run-qfail',
      status: 'completed',
      totalDiscovered: 2,
      totalNew: 2,
      totalDuplicate: 0,
      totalFailed: 0,
      sourceResults: [],
    });
    vi.mocked(api.processUserQueue).mockRejectedValueOnce(new Error('Gemini quota exceeded'));

    render(<GoogleJobRadarView savedJobs={[]} onToggleSaveJob={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /auto-match profile/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Gemini quota exceeded/i);
  });

  it('opens Filters drawer, hides globally zero-count options, combines server-side filters, and clears chips', async () => {
    vi.mocked(api.getRankedJobFacets).mockResolvedValue({
      total: 50,
      minScore: { '0.6': 30, '0.7': 20, '0.8': 10, '0.9': 0 },
      workModes: { remote: 22, hybrid: 8, onsite: 0 },
      seniority: { entry: 0, mid: 0, senior: 18, lead: 5 },
      postedWithin: { '24h': 0, '7d': 12, '30d': 40 },
      confirmedSponsor: 0,
    });
    vi.mocked(api.getRankedJobs).mockImplementation(async (opts) => {
      if (opts?.minScore === 0.8 && opts?.workModes?.includes('remote')) {
        const items = Array.from({ length: opts.offset ? 1 : 20 }, (_, i) =>
          makeJob((opts.offset ?? 0) + i + 1),
        );
        return pageOf(items, 21, opts.offset ?? 0);
      }
      if (
        opts?.minScore === 0.8 &&
        opts?.workModes?.length === 1 &&
        opts.workModes[0] === 'hybrid'
      ) {
        return pageOf([], 0, opts.offset ?? 0);
      }
      return pageOf([makeJob(1)], 50, opts?.offset ?? 0);
    });

    render(<GoogleJobRadarView savedJobs={[]} onToggleSaveJob={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'All Ranked (50)' })).toBeInTheDocument();

    const filtersBtn = await screen.findByRole('button', { name: 'Filters' });
    fireEvent.click(filtersBtn);

    const dialog = screen.getByRole('dialog', { name: 'Filters' });
    expect(dialog).toBeInTheDocument();

    // Globally empty options & sections are hidden
    expect(screen.queryByText(/Confirmed sponsor only/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sponsorship/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/9\+ \/ 10/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Onsite/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mid/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Entry/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Last 24 hours/)).not.toBeInTheDocument();

    // Non-empty global options render with counts
    fireEvent.click(screen.getByRole('radio', { name: /8\+ \/ 10/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Remote/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Hybrid/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Senior/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Last 7 days/ }));

    await waitFor(() => {
      expect(api.getRankedJobs).toHaveBeenLastCalledWith({
        minScore: 0.8,
        workModes: ['remote', 'hybrid'],
        seniority: ['senior'],
        postedWithin: '7d',
        limit: 20,
        offset: 0,
      });
    });
    expect(await screen.findByRole('button', { name: 'Show 21 jobs' })).toBeInTheDocument();

    // Close via Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters (5)' })).toBeInTheDocument();

    // Load more keeps active filters
    fireEvent.click(screen.getByRole('button', { name: /load more/i }));
    await waitFor(() => {
      expect(api.getRankedJobs).toHaveBeenLastCalledWith({
        minScore: 0.8,
        workModes: ['remote', 'hybrid'],
        seniority: ['senior'],
        postedWithin: '7d',
        limit: 20,
        offset: 20,
      });
    });

    // Removing Remote leaves combination with 0 results -> Hybrid stays enabled and empty state shows
    fireEvent.click(screen.getByRole('button', { name: 'Remove Remote filter' }));
    expect(await screen.findByText('No jobs match your filters')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Filters (4)' }));
    const reopenedDialog = screen.getByRole('dialog', { name: 'Filters' });
    expect(within(reopenedDialog).getByRole('checkbox', { name: /Hybrid/ })).not.toBeDisabled();
    fireEvent.click(within(reopenedDialog).getByRole('button', { name: 'Clear all' }));

    await waitFor(() => {
      expect(api.getRankedJobs).toHaveBeenLastCalledWith({ limit: 20, offset: 0 });
    });
    expect(await screen.findByRole('button', { name: 'Show 50 jobs' })).toBeInTheDocument();
  });
});
