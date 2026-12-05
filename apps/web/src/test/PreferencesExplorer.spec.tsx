import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PreferencesExplorer, DEFAULT_RANKING_WEIGHTS } from '../components/PreferencesExplorer';
import { api } from '../api/client';
import { LanguageProvider } from '../i18n/LanguageContext';

vi.mock('../api/client', () => ({
  api: {
    getRankedJobs: vi.fn(),
    getPreferences: vi.fn(),
    updateProfile: vi.fn(),
    updatePreferences: vi.fn(),
  },
}));

describe('PreferencesExplorer (Configurable Ranking Weights)', () => {
  const mockSavedJobIds: string[] = [];
  const mockToggleSave = vi.fn();
  const mockOpenDetail = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getRankedJobs).mockResolvedValue([]);
    vi.mocked(api.getPreferences).mockResolvedValue({
      id: 'pref-1',
      name: 'default',
      targetTitles: [],
      skills: [],
      locations: [],
      workModes: ['remote'],
      seniority: ['senior'],
      excludedCompanies: [],
      excludedKeywords: [],
      rankingWeights: DEFAULT_RANKING_WEIGHTS,
    });
    vi.mocked(api.updateProfile).mockResolvedValue({} as any);
    vi.mocked(api.updatePreferences).mockResolvedValue({} as any);
  });

  it('renders all ranking weight sliders and total percentage indicator', async () => {
    render(
      <LanguageProvider>
        <PreferencesExplorer
          savedJobIds={mockSavedJobIds}
          onToggleSaveJob={mockToggleSave}
          onOpenJobDetail={mockOpenDetail}
        />
      </LanguageProvider>,
    );

    expect(screen.getByText('Configurable Ranking Weights')).toBeInTheDocument();
    expect(screen.getByText('Experience & Seniority')).toBeInTheDocument();
    expect(screen.getByText('Technical Skills & Stack')).toBeInTheDocument();
    expect(screen.getByText('Role & Title Alignment')).toBeInTheDocument();
    expect(screen.getAllByText('Workplace Flexibility').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Compensation Alignment')).toBeInTheDocument();
    expect(screen.getByText('Total: 100%')).toBeInTheDocument();
  });

  it('updates weights when quick preset Experience-First is clicked', async () => {
    render(
      <LanguageProvider>
        <PreferencesExplorer
          savedJobIds={mockSavedJobIds}
          onToggleSaveJob={mockToggleSave}
          onOpenJobDetail={mockOpenDetail}
        />
      </LanguageProvider>,
    );

    const expPresetBtn = screen.getByText('Experience-First (50% Exp)');
    fireEvent.click(expPresetBtn);

    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('Total: 100%')).toBeInTheDocument();
  });

  it('saves custom ranking weights and profile preferences on save button click', async () => {
    render(
      <LanguageProvider>
        <PreferencesExplorer
          savedJobIds={mockSavedJobIds}
          onToggleSaveJob={mockToggleSave}
          onOpenJobDetail={mockOpenDetail}
        />
      </LanguageProvider>,
    );

    // Select Experience-First preset
    fireEvent.click(screen.getByText('Experience-First (50% Exp)'));

    // Click Save Preferences
    const saveBtn = screen.getByRole('button', { name: /save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(api.updatePreferences).toHaveBeenCalledWith(
        expect.objectContaining({
          rankingWeights: {
            experience: 0.5,
            skills: 0.25,
            title: 0.15,
            workMode: 0.1,
            compensation: 0,
          },
        }),
      );
      expect(api.updateProfile).toHaveBeenCalled();
    });
  });

  it('uses accessible heading hierarchy, slider labels, and avoids synthetic Competitive Compensation fallback', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue([
      {
        id: 'score-1',
        jobId: 'job-1',
        score: 0.8,
        explanation: 'Good match',
        matchedSkills: [],
        missingSkills: [],
        job: {
          id: 'job-1',
          title: 'Backend Engineer',
          company: 'Acme',
          location: 'Remote',
          rawSalary: null,
        },
      } as any,
    ]);

    render(
      <LanguageProvider>
        <PreferencesExplorer
          savedJobIds={['job-1']}
          onToggleSaveJob={mockToggleSave}
          onOpenJobDetail={mockOpenDetail}
        />
      </LanguageProvider>,
    );

    expect(await screen.findByText('Backend Engineer')).toBeInTheDocument();
    expect(screen.queryByText('Competitive Compensation')).not.toBeInTheDocument();
    expect(screen.getByRole('slider', { name: /Experience & Seniority/i })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: /Professional Identity/i }),
    ).toBeInTheDocument();
  });
});
