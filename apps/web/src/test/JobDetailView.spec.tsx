import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { JobDetailView } from '../components/JobDetailView';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getJobDetail: vi.fn(),
    getStorageAccounts: vi.fn(),
    translateJob: vi.fn(),
    createJobNote: vi.fn(),
    updateJobNote: vi.fn(),
    deleteJobNote: vi.fn(),
    tailorPitch: vi.fn(),
    generateCoverLetter: vi.fn(),
    downloadCoverLetterPdf: vi.fn(),
    generateTailoredResume: vi.fn(),
    downloadTailoredResumePdf: vi.fn(),
    trackApplication: vi.fn(),
    updateApplication: vi.fn(),
    deleteApplication: vi.fn(),
    rerankJob: vi.fn(),
    generateJobReport: vi.fn(),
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
      breakdown: {
        experienceScore: 0.9,
        skillsScore: 0.85,
        titleScore: 0.8,
        workModeScore: 1.0,
        compensationScore: 0.75,
        appliedWeights: {
          experience: 0.4,
          skills: 0.3,
          title: 0.15,
          workMode: 0.1,
          compensation: 0.05,
        },
      },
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
    expect(screen.getByText('8.8 / 10 Fit')).toBeInTheDocument();
    expect(screen.getByText('8.8 / 10')).toBeInTheDocument();
    expect(screen.getByText('Strong Distributed Systems and TypeScript fit.')).toBeInTheDocument();
    // Internal engine breakdown weights must remain hidden from end users
    expect(screen.queryByText(/Experience \(40%\)/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Work Mode \(10%\)/i)).not.toBeInTheDocument();

    // Only "Why this fits your profile" is open by default; other cards start collapsed
    const fitToggle = screen.getByRole('button', { name: /Why this fits your profile/i });
    const strategyToggle = screen.getByRole('button', { name: /Fit & Strategy Breakdown/i });
    const descToggle = screen.getByRole('button', { name: /Role Description/i });
    const materialsToggle = screen.getByRole('button', { name: /Application Materials/i });

    expect(fitToggle).toHaveAttribute('aria-expanded', 'true');
    expect(strategyToggle).toHaveAttribute('aria-expanded', 'false');
    expect(descToggle).toHaveAttribute('aria-expanded', 'false');
    expect(materialsToggle).toHaveAttribute('aria-expanded', 'false');

    // Expanding multiple sections keeps all expanded simultaneously
    fireEvent.click(strategyToggle);
    fireEvent.click(descToggle);
    fireEvent.click(materialsToggle);

    expect(fitToggle).toHaveAttribute('aria-expanded', 'true');
    expect(strategyToggle).toHaveAttribute('aria-expanded', 'true');
    expect(descToggle).toHaveAttribute('aria-expanded', 'true');
    expect(materialsToggle).toHaveAttribute('aria-expanded', 'true');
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
    expect(await screen.findByText('4.2 / 10 Fit')).toBeInTheDocument();
    expect(screen.getByText('4.2 / 10')).toBeInTheDocument();
    expect(
      screen.getByText('Refreshed fit analysis with grounded Python requirements.'),
    ).toBeInTheDocument();
  });

  it('shows Generate Fit Report when score >= 0.60 and reportData is absent, calling api.generateJobReport', async () => {
    vi.mocked(api.getJobDetail).mockResolvedValueOnce({
      ...baseDetail,
      ranking: { ...baseDetail.ranking, reportData: null },
    });
    vi.mocked(api.generateJobReport).mockResolvedValueOnce(baseDetail);

    render(
      <JobDetailView
        jobId="job-1"
        onBack={vi.fn()}
        onApplyJob={vi.fn()}
        onNavigateConnections={vi.fn()}
      />,
    );

    const reportBtn = await screen.findByRole('button', { name: /Generate Fit Report/i });
    fireEvent.click(reportBtn);

    await waitFor(() => {
      expect(api.generateJobReport).toHaveBeenCalledWith('job-1');
    });
    expect(
      await screen.findByText(/Focus on backend throughput and distributed reliability\./i),
    ).toBeInTheDocument();
  });

  it('shows Run AI Evaluation for baseline-scored jobs', async () => {
    vi.mocked(api.getJobDetail).mockResolvedValueOnce({
      ...baseDetail,
      ranking: { ...baseDetail.ranking, rankingVersion: 'baseline-2.0', reportData: null },
    });

    render(
      <JobDetailView
        jobId="job-1"
        onBack={vi.fn()}
        onApplyJob={vi.fn()}
        onNavigateConnections={vi.fn()}
      />,
    );

    expect(await screen.findByRole('button', { name: /Run AI Evaluation/i })).toBeInTheDocument();
  });

  it('supports inline Translate toggle, Status label, Save Note multi-note feed, and Cover Letter / Resume PDF download', async () => {
    vi.mocked(api.getJobDetail).mockResolvedValueOnce({
      ...baseDetail,
      job: {
        ...baseDetail.job,
        description: 'Entwicklung von Treibern mit NI LabVIEW.',
      },
      notes: [
        {
          id: 'note-0',
          userId: 'user-1',
          jobId: 'job-1',
          content: 'Existing note',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    });

    vi.mocked(api.translateJob).mockResolvedValueOnce({
      jobId: 'job-1',
      targetLang: 'en',
      detectedLanguage: 'de',
      translatedDescription: 'Driver development with NI LabVIEW.',
      cached: false,
      provider: 'gemini',
      model: 'gemini-2.0-flash',
    });

    vi.mocked(api.createJobNote).mockResolvedValueOnce({
      id: 'note-1',
      userId: 'user-1',
      jobId: 'job-1',
      content: 'Follow up with hiring manager',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    vi.mocked(api.updateJobNote).mockResolvedValueOnce({
      id: 'note-1',
      userId: 'user-1',
      jobId: 'job-1',
      content: 'Updated follow up note',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    vi.mocked(api.deleteJobNote).mockResolvedValueOnce({ success: true });

    vi.mocked(api.generateCoverLetter).mockResolvedValueOnce({
      jobId: 'job-1',
      language: 'en',
      subjectLine: 'Application for Staff Platform Engineer',
      contentMarkdown: 'Dear Acme Corp Hiring Team,\n\nI am excited to apply.',
      groundedHighlights: ['TypeScript'],
      provider: 'gemini',
      model: 'gemini-2.0-flash',
      cached: false,
    });
    vi.mocked(api.downloadCoverLetterPdf).mockResolvedValueOnce({
      blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      fileName: 'cover-letter.pdf',
    });

    vi.mocked(api.generateTailoredResume).mockResolvedValueOnce({
      jobId: 'job-1',
      language: 'en',
      candidateName: 'Ada Lovelace',
      contactLine: 'ada@example.com',
      targetTitle: 'Staff Platform Engineer',
      professionalSummary: 'Distributed backend leader.',
      highlightedSkills: ['TypeScript', 'PostgreSQL'],
      tailoredExperiences: [
        {
          title: 'Staff Engineer',
          company: 'Beta',
          period: '2023 - Present',
          bullets: ['Scaled API'],
        },
      ],
      education: ['B.Sc. CS'],
      certifications: [],
      gapsNotClaimed: ['Kubernetes'],
      contentMarkdown: '# Ada Lovelace',
      provider: 'gemini',
      model: 'gemini-2.0-flash',
      cached: false,
    });
    vi.mocked(api.downloadTailoredResumePdf).mockResolvedValueOnce({
      blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      fileName: 'resume.pdf',
    });

    const createObjectUrlSpy = vi.fn(() => 'blob:mock-pdf');
    const revokeObjectUrlSpy = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrlSpy,
      revokeObjectURL: revokeObjectUrlSpy,
    });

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

    // Status label instead of Pipeline Stage
    expect(screen.getByLabelText('Status')).toBeInTheDocument();
    expect(screen.queryByText('Pipeline Stage')).not.toBeInTheDocument();

    // Expand Role Description then test Translate toggle
    fireEvent.click(screen.getByRole('button', { name: /Role Description/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
    expect(await screen.findByText('Driver development with NI LabVIEW.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show original' }));
    expect(await screen.findByText('Entwicklung von Treibern mit NI LabVIEW.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
    expect(await screen.findByText('Driver development with NI LabVIEW.')).toBeInTheDocument();
    expect(api.translateJob).toHaveBeenCalledTimes(1);

    // Multi-note composer + feed beneath Save Note
    expect(screen.getByText('Existing note')).toBeInTheDocument();
    const noteInput = screen.getByLabelText(/Notes/i);
    fireEvent.change(noteInput, { target: { value: 'Follow up with hiring manager' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Note' }));
    expect(await screen.findByText('Follow up with hiring manager')).toBeInTheDocument();

    // Edit and delete newly created note
    const editButtons = screen.getAllByRole('button', { name: 'Edit note' });
    fireEvent.click(editButtons[0]);
    const editTextarea = screen.getByDisplayValue('Follow up with hiring manager');
    fireEvent.change(editTextarea, { target: { value: 'Updated follow up note' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save edited note' }));
    await waitFor(() => {
      expect(api.updateJobNote).toHaveBeenCalledWith('job-1', 'note-1', {
        content: 'Updated follow up note',
      });
    });
    expect(await screen.findByText('Updated follow up note')).toBeInTheDocument();

    const deleteButtons = screen.getAllByRole('button', { name: 'Delete note' });
    fireEvent.click(deleteButtons[0]);
    expect(screen.getByRole('button', { name: /Confirm Delete note/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm Delete note/i }));
    await waitFor(() => {
      expect(screen.queryByText('Updated follow up note')).not.toBeInTheDocument();
    });

    // Expand Application Materials then test Cover Letter tab + PDF download
    fireEvent.click(screen.getByRole('button', { name: /Application Materials/i }));
    fireEvent.click(screen.getByRole('tab', { name: 'Cover Letter' }));
    fireEvent.click(screen.getByRole('button', { name: /Generate cover letter/i }));
    expect(await screen.findByText(/Dear Acme Corp Hiring Team/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Download PDF/i }));
    await waitFor(() => {
      expect(api.downloadCoverLetterPdf).toHaveBeenCalledWith('job-1');
    });

    // Tailored Resume tab + gapsNotClaimed + PDF download
    fireEvent.click(screen.getByRole('tab', { name: 'Tailored Resume' }));
    fireEvent.click(screen.getByRole('button', { name: /Generate tailored resume/i }));
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText(/Unmatched job requirements/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Download PDF/i }));
    await waitFor(() => {
      expect(api.downloadTailoredResumePdf).toHaveBeenCalledWith('job-1');
    });
  });

  it('displays neutral sponsorship badge and penalty details from ranking.feasibility', async () => {
    vi.mocked(api.getJobDetail).mockResolvedValue({
      ...baseDetail,
      ranking: {
        ...baseDetail.ranking,
        feasibility: {
          location: {
            status: 'mismatch',
            resolvedCountryIso2: 'GB',
            resolvedLabel: 'London, United Kingdom',
            detail: 'Location "London, United Kingdom" is outside your preferred locations.',
          },
          sponsorship: {
            status: 'unconfirmed',
            badgeLabel: 'Not in United Kingdom Register',
            detail: 'Company was not matched in the United Kingdom register.',
            jobCountryIso2: 'GB',
            jobCountryName: 'United Kingdom',
            registerCoverage: 'active_register',
            requiresSponsorshipForUser: true,
          },
          locationPenalty: 0.12,
          sponsorshipPenalty: 0.08,
        },
      },
    } as any);

    render(<JobDetailView jobId="job-1" onBack={vi.fn()} onApplyJob={vi.fn()} />);

    expect(
      await screen.findByText(
        /Location "London, United Kingdom" is outside your preferred locations\. \(-12%\)/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Not in United Kingdom Register')).not.toBeInTheDocument();
    expect(
      screen.getByText(/Company was not matched in the United Kingdom register\. \(-8%\)/),
    ).toBeInTheDocument();
  });
});
