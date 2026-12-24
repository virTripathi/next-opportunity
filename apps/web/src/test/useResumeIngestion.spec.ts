import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useResumeIngestion } from '../hooks/useResumeIngestion';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getStorageAccounts: vi.fn(),
    uploadDocument: vi.fn(),
    extractDocument: vi.fn(),
    parsePreview: vi.fn(),
    updateProfile: vi.fn(),
    updatePreferences: vi.fn(),
    applyExtraction: vi.fn(),
  },
}));

describe('useResumeIngestion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retries failed extraction without another upload', async () => {
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'existing' });
    vi.mocked(api.extractDocument)
      .mockRejectedValueOnce(new Error('Provider offline'))
      .mockResolvedValueOnce({ skills: [] } as any);
    const { result } = renderHook(() => useResumeIngestion());
    const file = new File(['resume'], 'resume.txt');
    await act(async () => {
      await expect(result.current.parseResume({ file })).rejects.toThrow(
        /Resume saved.*Provider offline/,
      );
      await expect(result.current.parseResume({ file })).resolves.toMatchObject({
        documentId: 'existing',
      });
    });
    expect(api.uploadDocument).toHaveBeenCalledTimes(1);
  });

  it('uploads to google_drive when connected and runs extraction', async () => {
    vi.mocked(api.getStorageAccounts).mockResolvedValue([
      { id: 'acc-1', provider: 'google_drive', accountIdentifier: 'user@gmail.com' },
    ]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'doc-1' });
    vi.mocked(api.extractDocument).mockResolvedValue({
      headline: 'Backend Engineer',
      skills: [{ name: 'TypeScript', years: 4 }],
      targetTitles: ['Backend Engineer'],
    } as any);

    const { result } = renderHook(() => useResumeIngestion());
    const file = new File(['%PDF-1.4'], 'Resume.pdf', { type: 'application/pdf' });

    let parsed: any;
    await act(async () => {
      parsed = await result.current.parseResume({ file });
    });

    expect(api.uploadDocument).toHaveBeenCalledWith(file, 'Resume.pdf', 'google_drive', {
      skipAutoSync: true,
    });
    expect(api.extractDocument).toHaveBeenCalledWith('doc-1', { syncAutofill: true });
    expect(parsed).toEqual({
      documentId: 'doc-1',
      extraction: expect.objectContaining({
        headline: 'Backend Engineer',
        targetTitles: ['Backend Engineer'],
      }),
    });
  });

  it('falls back to local storage provider when Google Drive is not connected', async () => {
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.uploadDocument).mockResolvedValue({ id: 'doc-2' });
    vi.mocked(api.extractDocument).mockResolvedValue({
      skills: [{ name: 'Go' }],
      targetTitles: [],
    } as any);

    const { result } = renderHook(() => useResumeIngestion());
    const file = new File(['%PDF-1.4'], 'Local.pdf', { type: 'application/pdf' });

    await act(async () => {
      await result.current.parseResume({ file });
    });

    expect(api.uploadDocument).toHaveBeenCalledWith(file, 'Local.pdf', 'local', {
      skipAutoSync: true,
    });
  });

  it('surfaces real API errors without swallowing them', async () => {
    vi.mocked(api.getStorageAccounts).mockResolvedValue([]);
    vi.mocked(api.uploadDocument).mockRejectedValue(new Error('Upload limit exceeded'));

    const { result } = renderHook(() => useResumeIngestion());
    const file = new File(['%PDF-1.4'], 'Bad.pdf', { type: 'application/pdf' });

    await expect(
      act(async () => {
        await result.current.parseResume({ file });
      }),
    ).rejects.toThrow('Upload limit exceeded');
  });

  it('persists profile and preferences once without redundant applyExtraction double-write', async () => {
    vi.mocked(api.updateProfile).mockResolvedValue({ id: 'u1' } as any);
    vi.mocked(api.updatePreferences).mockResolvedValue({ id: 'p1' } as any);

    const { result } = renderHook(() => useResumeIngestion());

    await act(async () => {
      await result.current.saveCandidateSetup({
        name: 'Ada',
        headline: 'Staff Engineer',
        bio: '',
        skills: [{ name: 'TypeScript', years: 5 }],
        targetTitles: ['Staff Engineer'],
        targetWorkModes: ['remote'],
        targetSeniority: ['lead'],
        documentId: 'doc-9',
      });
    });

    expect(api.updateProfile).toHaveBeenCalledTimes(1);
    expect(api.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Ada',
        skills: [{ name: 'TypeScript', years: 5 }],
        targetTitles: ['Staff Engineer'],
      }),
    );
    expect(api.updatePreferences).toHaveBeenCalledTimes(1);
    expect(api.updatePreferences).toHaveBeenCalledWith(
      expect.objectContaining({
        skills: ['TypeScript'],
        targetTitles: ['Staff Engineer'],
        workModes: ['remote'],
        seniority: ['lead'],
      }),
    );
    expect(api.applyExtraction).not.toHaveBeenCalled();
  });
});
