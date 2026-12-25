import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { UserSetupJourney } from '../components/UserSetupJourney';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getStorageAccounts: vi.fn().mockResolvedValue([]),
    getOnboardingReadiness: vi.fn().mockResolvedValue({
      hasProfileCriteria: false,
      hasCvDocument: false,
      skillsCount: 0,
      targetTitlesCount: 0,
      freeCvExtractionAvailable: true,
      serverLlmConfigured: true,
      serverFallbackRanking: false,
    }),
    verifyByokKey: vi.fn().mockResolvedValue({
      valid: true,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
    }),
    uploadDocument: vi.fn(),
    extractDocument: vi.fn(),
    parsePreview: vi.fn(),
    updateProfile: vi.fn().mockResolvedValue({ id: 'user-1' }),
    updatePreferences: vi.fn().mockResolvedValue({ id: 'pref-1' }),
    applyExtraction: vi.fn().mockResolvedValue({}),
  },
}));

describe('UserSetupJourney Component (Minimal Onboarding)', () => {
  const mockUser = {
    id: 'user-1',
    email: 'developer@example.com',
    name: 'Ada Lovelace',
    role: 'admin',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renders resume dropzone without Drive OAuth interruption or 4-step chrome', () => {
    const onSkip = vi.fn();
    render(<UserSetupJourney user={mockUser} onComplete={vi.fn()} onSkip={onSkip} />);

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Upload resume file/i })).toHaveAttribute(
      'tabIndex',
      '0',
    );
    expect(screen.getByText(/Drop your resume here or browse/i)).toBeInTheDocument();
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput.getAttribute('accept')).toBe('.pdf,.txt,.md');
    expect(screen.queryByText(/DOCX/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Enter role & skills manually/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Integrate Google Drive/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/1\. Register/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/4\. Job Radar/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Skip for now/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('allows switching to manual entry and completing setup with core matching criteria', async () => {
    const onComplete = vi.fn();
    render(<UserSetupJourney user={mockUser} onComplete={onComplete} />);

    fireEvent.click(screen.getByRole('button', { name: /Enter role & skills manually/i }));
    fireEvent.click(screen.getByRole('button', { name: '+TypeScript' }));

    const detailsToggle = screen.getByText(/Optional details/i).closest('details');
    expect(detailsToggle).not.toHaveAttribute('open');
    expect(screen.queryByLabelText(/Current Compensation/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Minimum Expected Compensation/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Compensation currency/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Save & Continue/i }));

    expect(await screen.findByText(/Connect your AI key \(optional\)/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Get Google Gemini API key/i })).toHaveAttribute(
      'href',
      'https://aistudio.google.com/app/apikey',
    );
    expect(
      screen.getByRole('option', { name: /Gemini 3\.5 Flash-Lite \(Recommended\)/i }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Skip for now & find matching jobs/i }));

    await waitFor(() => {
      expect(api.updateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          skills: [{ name: 'TypeScript' }],
        }),
      );
      expect(api.updatePreferences).toHaveBeenCalledWith(
        expect.objectContaining({
          skills: ['TypeScript'],
        }),
      );
      expect(sessionStorage.getItem('no_byok_skipped_onboarding')).toBe('true');
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
  });

  it('parses uploaded resume and surfaces extracted skills in step 2 verify view', async () => {
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'doc-1' });
    vi.mocked(api.extractDocument).mockResolvedValue({
      headline: 'Backend Engineer',
      skills: [{ name: 'Rust' }, { name: 'PostgreSQL' }],
      targetTitles: ['Backend Engineer'],
      inferredWorkModes: ['remote'],
      inferredSeniority: ['senior'],
    } as any);

    const { container } = render(<UserSetupJourney user={mockUser} onComplete={vi.fn()} />);

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.4'], 'Ada_CV.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));

    expect(await screen.findByText(/Confirm your matching criteria/i)).toBeInTheDocument();
    expect(screen.getByText('Rust')).toBeInTheDocument();
    expect(screen.getByText('Backend Engineer')).toBeInTheDocument();
    expect(screen.queryByText(/AI Intelligence Parsed/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Current Compensation/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Minimum Expected Compensation/i)).toBeInTheDocument();
  });
});
