import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CVIntelligenceExplorer } from '../components/CVIntelligenceExplorer';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getRankedJobs: vi.fn(),
    getStorageAccounts: vi.fn(),
    updateProfile: vi.fn(),
    uploadDocument: vi.fn(),
    extractDocument: vi.fn(),
    applyExtraction: vi.fn(),
    tailorPitch: vi.fn(),
  },
}));

describe('CVIntelligenceExplorer integrity and accessibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not fabricate Primary_Resume.pdf or Strong Match when verdict is SKIP', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue([
      {
        id: 'score-1',
        jobId: 'job-1',
        score: 0.85,
        verdict: 'SKIP',
        explanation: 'Role does not match candidate background.',
        matchedSkills: [],
        missingSkills: ['DATEV'],
        job: {
          id: 'job-1',
          title: 'IT-Berater DATEV',
          company: 'KanzleiWerk GmbH',
          location: 'Berlin',
        },
      } as any,
    ]);

    const { rerender } = render(
      <CVIntelligenceExplorer
        userProfile={
          {
            id: 'u1',
            name: 'Inspect Admin',
            skills: [{ name: 'TypeScript' }],
            targetTitles: ['Senior Software Engineer'],
            documents: [],
          } as any
        }
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('IT-Berater DATEV')).toBeInTheDocument();
    });

    expect(screen.queryByText('Primary_Resume.pdf')).not.toBeInTheDocument();
    expect(screen.getByText('No resume file uploaded')).toBeInTheDocument();
    expect(screen.queryByText('Strong Match')).not.toBeInTheDocument();
    expect(screen.getByText(/Skip|Low Match/i)).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: /select ranked opportunity/i }),
    ).toBeInTheDocument();

    rerender(
      <CVIntelligenceExplorer
        userProfile={
          {
            id: 'u1',
            name: 'Inspect Admin',
            skills: [{ name: 'TypeScript' }],
            targetTitles: ['Senior Software Engineer'],
            documents: [{ fileName: 'Updated_CV.pdf' }],
          } as any
        }
      />,
    );
    expect(screen.getByText('Updated_CV.pdf')).toBeInTheDocument();
  });

  it('uploads resume to google_drive when a Google Drive storage account is connected', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue([]);
    vi.mocked(api.getStorageAccounts).mockResolvedValue([
      { id: 'acc-1', provider: 'google_drive', accountIdentifier: 'user@gmail.com' },
    ]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'doc-1' });

    const { container } = render(
      <CVIntelligenceExplorer
        userProfile={
          {
            id: 'u1',
            name: 'Inspect Admin',
            skills: [],
            targetTitles: [],
            documents: [],
          } as any
        }
      />,
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.4 resume'], 'Resume_2026.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(api.uploadDocument).toHaveBeenCalledWith(file, 'Resume_2026.pdf', 'google_drive');
    });
  });

  it('falls back to local storage provider when Google Drive is not connected', async () => {
    vi.mocked(api.getRankedJobs).mockResolvedValue([]);
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'doc-2' });

    const { container } = render(
      <CVIntelligenceExplorer
        userProfile={
          {
            id: 'u1',
            name: 'Inspect Admin',
            skills: [],
            targetTitles: [],
            documents: [],
          } as any
        }
      />,
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.4 resume'], 'Local_Resume.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(api.uploadDocument).toHaveBeenCalledWith(file, 'Local_Resume.pdf', 'local');
    });
  });
});
