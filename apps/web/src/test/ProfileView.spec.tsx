import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProfileView } from '../components/ProfileView';
import { api } from '../api/client';
import { DEFAULT_RANKING_WEIGHTS } from '@runglane/shared-types';

vi.mock('../api/client', () => ({
  api: {
    getStorageAccounts: vi.fn(),
    getGoogleAuthUrl: vi.fn(),
    disconnectStorageAccount: vi.fn(),
    getOutreachQueue: vi.fn(),
    uploadDocument: vi.fn(),
    extractDocument: vi.fn(),
    applyExtraction: vi.fn(),
    setPrimaryDocument: vi.fn(),
    deleteDocument: vi.fn(),
    getOnboardingReadiness: vi.fn().mockResolvedValue({
      hasProfileCriteria: true,
      hasCvDocument: true,
      skillsCount: 1,
      targetTitlesCount: 1,
      freeCvExtractionAvailable: true,
      serverLlmConfigured: true,
      serverFallbackRanking: false,
    }),
    createExperience: vi.fn(),
    deleteExperience: vi.fn(),
    getPreferences: vi.fn(),
    updateProfile: vi.fn(),
    updatePreferences: vi.fn(),
    getAutofillProfileBundle: vi.fn(),
  },
}));

describe('ProfileView (Centralized Profile Hub)', () => {
  const sampleProfile = {
    id: 'u1',
    name: 'Virat Tripathi',
    headline: 'Backend Engineer',
    skills: [{ name: 'TypeScript', years: 4 }],
    targetTitles: ['Backend Engineer'],
    targetWorkModes: ['remote'],
    targetSeniority: ['senior'],
    documents: [],
  } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.pushState(null, '', '/profile');
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.getOutreachQueue).mockResolvedValue({
      gmailConnected: false,
      gmailEmail: null,
    } as any);
    vi.mocked(api.getPreferences).mockResolvedValue({
      id: 'pref-1',
      name: 'default',
      targetTitles: ['Backend Engineer'],
      skills: ['TypeScript'],
      locations: [],
      workModes: ['remote'],
      seniority: ['senior'],
      excludedCompanies: [],
      excludedKeywords: [],
      rankingWeights: DEFAULT_RANKING_WEIGHTS,
    });
    vi.mocked(api.updateProfile).mockResolvedValue(sampleProfile);
    vi.mocked(api.updatePreferences).mockResolvedValue({} as any);
    vi.mocked(api.getAutofillProfileBundle).mockResolvedValue({
      email: 'virat@example.com',
      fullName: 'Virat Tripathi',
      openToRelocation: false,
      needsVisaSponsorship: false,
      autofillProfile: {
        firstName: 'Virat',
        lastName: 'Tripathi',
        workAuthByCountry: {},
        eeoPreferences: {},
        preferredDocFormat: 'pdf',
      },
      educations: [],
      certifications: [],
      languages: [],
      experiences: [],
      primaryResume: null,
    } as any);
  });

  it('retries extraction of the saved resume from the error message', async () => {
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'saved' });
    vi.mocked(api.extractDocument)
      .mockRejectedValueOnce(new Error('Offline'))
      .mockRejectedValueOnce(new Error('Still offline'));
    const { container } = render(
      <ProfileView userProfile={sampleProfile} onRefreshProfile={vi.fn()} />,
    );
    fireEvent.change(container.querySelector('input[type=file]')!, {
      target: { files: [new File(['resume'], 'resume.txt')] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry extraction' }));
    expect(await screen.findByText('Still offline')).toBeInTheDocument();
    expect(api.uploadDocument).toHaveBeenCalledTimes(1);
    expect(api.extractDocument).toHaveBeenLastCalledWith('saved', { syncAutofill: true });
  });

  it('uploads resume to google_drive when connected, runs extraction, and never fabricates Primary_Resume.pdf', async () => {
    vi.mocked(api.getStorageAccounts).mockResolvedValue([
      { id: 'acc-1', provider: 'google_drive', accountIdentifier: 'user@gmail.com' },
    ]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'doc-1' });
    vi.mocked(api.extractDocument).mockResolvedValue({
      headline: 'Staff Backend Engineer',
      skills: [{ name: 'Go' }],
      targetTitles: ['Staff Backend Engineer'],
      inferredWorkModes: ['remote'],
      inferredSeniority: ['lead'],
    } as any);
    vi.mocked(api.applyExtraction).mockResolvedValue({} as any);

    const onRefreshProfile = vi.fn();
    const { container } = render(
      <ProfileView userProfile={sampleProfile} onRefreshProfile={onRefreshProfile} />,
    );

    expect(screen.queryByText('Primary_Resume.pdf')).not.toBeInTheDocument();
    expect(screen.getByText(/No resume uploaded/i)).toBeInTheDocument();

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.4'], 'Resume_2026.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(api.uploadDocument).toHaveBeenCalledWith(file, 'Resume_2026.pdf', 'google_drive', {
        skipAutoSync: true,
      });
      expect(api.extractDocument).toHaveBeenCalledWith('doc-1', { syncAutofill: true });
      expect(api.updateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          headline: 'Staff Backend Engineer',
          skills: [{ name: 'Go' }],
          targetTitles: ['Staff Backend Engineer'],
        }),
      );
      expect(api.updatePreferences).toHaveBeenCalledWith(
        expect.objectContaining({
          skills: ['Go'],
          targetTitles: ['Staff Backend Engineer'],
        }),
      );
      expect(api.applyExtraction).not.toHaveBeenCalled();
      expect(onRefreshProfile).toHaveBeenCalled();
    });
  });

  it('falls back to local storage provider when Google Drive is not connected', async () => {
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'doc-2' });
    vi.mocked(api.extractDocument).mockResolvedValue({
      skills: [],
      targetTitles: [],
    } as any);
    vi.mocked(api.applyExtraction).mockResolvedValue({} as any);

    const { container } = render(<ProfileView userProfile={sampleProfile} />);

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.4'], 'Local.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(api.uploadDocument).toHaveBeenCalledWith(file, 'Local.pdf', 'local', {
        skipAutoSync: true,
      });
    });
  });

  it('stores subsequent CVs without running extraction when freeCvExtractionAvailable is false and BYOK is absent', async () => {
    vi.mocked(api.getOnboardingReadiness).mockResolvedValueOnce({
      hasProfileCriteria: true,
      hasCvDocument: true,
      skillsCount: 1,
      targetTitlesCount: 1,
      freeCvExtractionAvailable: false,
      serverLlmConfigured: true,
      serverFallbackRanking: false,
    });
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'doc-2' });

    const { container } = render(<ProfileView userProfile={sampleProfile} />);

    // Wait for readiness check to settle
    await waitFor(() => {
      expect(api.getOnboardingReadiness).toHaveBeenCalled();
    });

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.4'], 'Tailored_CV_2.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(api.uploadDocument).toHaveBeenCalledWith(file, 'Tailored_CV_2.pdf', 'local', {
        skipAutoSync: true,
      });
    });
    expect(api.extractDocument).not.toHaveBeenCalled();
    expect(await screen.findByText(/Stored Tailored_CV_2\.pdf/i)).toBeInTheDocument();
  });

  it('centralizes preferences, tucks ranking weights into a collapsed disclosure, and omits unpersisted searchStatus or duplicate Saved grid', async () => {
    render(<ProfileView userProfile={sampleProfile} initialTab="preferences" />);

    expect(
      await screen.findByRole('heading', { level: 2, name: /Professional Identity/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Actively Looking/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Stealth \/ Exploring/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Saved Opportunities/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Current Compensation/i)).not.toBeInTheDocument();

    const currencySelect = screen.getByLabelText(/Compensation currency/i);
    const minCompInput = screen.getByLabelText(/Minimum Expected Compensation/i);
    fireEvent.change(currencySelect, { target: { value: 'EUR' } });
    fireEvent.change(minCompInput, { target: { value: '160000' } });

    const weightsDetails = screen.getByText(/Advanced ranking weights/i).closest('details');
    expect(weightsDetails).not.toHaveAttribute('open');

    fireEvent.click(screen.getByText('Experience-First (50% Exp)'));
    expect(screen.getByText('Total: 100%')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: /Experience & Seniority/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Save Preferences/i }));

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
      expect(api.updateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          targetCompensation: '160000 EUR',
        }),
      );
    });
  });

  it('hosts Google Drive OAuth and Gmail status inside the Connections tab', async () => {
    vi.mocked(api.getGoogleAuthUrl).mockResolvedValue({
      url: 'https://accounts.google.com/o/oauth2',
    });
    render(<ProfileView userProfile={sampleProfile} initialTab="connections" />);

    expect(await screen.findByText('Google Drive')).toBeInTheDocument();
    expect(screen.getByText('Gmail')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect Drive/i })).toBeInTheDocument();
  });

  it('handles drive_connected=true OAuth callback query parameter cleanly', async () => {
    window.history.pushState(null, '', '/profile?tab=connections&drive_connected=true');
    vi.mocked(api.getStorageAccounts).mockResolvedValue([
      { id: 'acc-1', provider: 'google_drive', accountIdentifier: 'user@gmail.com' },
    ]);

    render(<ProfileView userProfile={sampleProfile} initialTab="connections" />);

    expect(await screen.findByText('Google Drive connected.')).toBeInTheDocument();
    expect(screen.getByText(/Storing uploaded resumes in user@gmail\.com/i)).toBeInTheDocument();
  });

  it('disconnects Google Drive via api.disconnectStorageAccount when Disconnect is clicked', async () => {
    vi.mocked(api.getStorageAccounts).mockResolvedValueOnce([
      { id: 'acc-1', provider: 'google_drive', accountIdentifier: 'user@gmail.com' },
    ]);
    vi.mocked(api.disconnectStorageAccount).mockResolvedValue({} as any);

    render(<ProfileView userProfile={sampleProfile} initialTab="connections" />);

    const disconnectBtn = await screen.findByRole('button', { name: /Disconnect/i });
    fireEvent.click(disconnectBtn);

    await waitFor(() => {
      expect(api.disconnectStorageAccount).toHaveBeenCalledWith('google_drive');
    });
    expect(await screen.findByText(/Google Drive disconnected/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect Drive/i })).toBeInTheDocument();
  });

  it('displays the primary CV filename cleanly rather than strategy reports or No resume uploaded', () => {
    render(
      <ProfileView
        userProfile={{
          ...sampleProfile,
          documents: [
            {
              id: 'doc-strategy',
              type: 'career_strategy',
              fileName: 'Acme_Strategy.md',
              isPrimary: false,
            },
            {
              id: 'doc-cv',
              type: 'cv',
              fileName: 'Virat_Backend_CV.pdf',
              title: 'Virat_Backend_CV.pdf',
              isPrimary: true,
            },
          ],
        }}
      />,
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'Virat_Backend_CV.pdf' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/No resume uploaded/i)).not.toBeInTheDocument();
  });

  it('exposes document Set Primary / Delete and experience Add / Remove controls', async () => {
    vi.mocked(api.setPrimaryDocument).mockResolvedValue({} as any);
    vi.mocked(api.deleteDocument).mockResolvedValue(undefined);
    vi.mocked(api.createExperience).mockResolvedValue({
      id: 'exp-2',
      title: 'Lead Engineer',
    } as any);
    vi.mocked(api.deleteExperience).mockResolvedValue(undefined);
    const onRefreshProfile = vi.fn();

    render(
      <ProfileView
        userProfile={{
          ...sampleProfile,
          documents: [
            {
              id: 'doc-cv-1',
              type: 'cv',
              fileName: 'Primary_CV.pdf',
              title: 'Primary_CV.pdf',
              storageProvider: 'local',
              isPrimary: true,
            },
            {
              id: 'doc-cv-2',
              type: 'cv',
              fileName: 'Secondary_CV.pdf',
              title: 'Secondary_CV.pdf',
              storageProvider: 'local',
              isPrimary: false,
            },
          ],
          experiences: [
            {
              id: 'exp-1',
              title: 'Senior Backend Engineer',
              company: 'Acme Corp',
              isCurrent: true,
            },
          ],
        }}
        onRefreshProfile={onRefreshProfile}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Set Secondary_CV\.pdf as primary/i }));
    await waitFor(() => {
      expect(api.setPrimaryDocument).toHaveBeenCalledWith('doc-cv-2');
    });

    fireEvent.click(screen.getByRole('button', { name: /Delete document Secondary_CV\.pdf/i }));
    expect(api.deleteDocument).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: /Confirm Delete document Secondary_CV\.pdf/i }),
    );
    await waitFor(() => {
      expect(api.deleteDocument).toHaveBeenCalledWith('doc-cv-2');
    });

    expect(screen.getByText(/Senior Backend Engineer/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Experience title/i), {
      target: { value: 'Lead Engineer' },
    });
    fireEvent.change(screen.getByLabelText(/Experience company/i), {
      target: { value: 'Stripe' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add experience/i }));
    await waitFor(() => {
      expect(api.createExperience).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Lead Engineer',
          company: 'Stripe',
        }),
      );
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Remove experience Senior Backend Engineer/i }),
    );
    expect(api.deleteExperience).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: /Confirm Remove experience Senior Backend Engineer/i }),
    );
    await waitFor(() => {
      expect(api.deleteExperience).toHaveBeenCalledWith('exp-1');
    });
  });

  it('warns before switching tabs when unsaved changes exist and discards only when confirmed', async () => {
    render(<ProfileView userProfile={sampleProfile} />);

    fireEvent.click(screen.getByRole('button', { name: /\+Go/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Preferences/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/unsaved changes/i);
    expect(screen.getByRole('tab', { name: /Resume & Skills/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: /Keep editing/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Resume & Skills/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    fireEvent.click(screen.getByRole('tab', { name: /Preferences/i }));
    fireEvent.click(screen.getByRole('button', { name: /Discard & switch/i }));
    expect(screen.getByRole('tab', { name: /Preferences/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
