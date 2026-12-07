import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ExtensionDownloadView } from '../components/ExtensionDownloadView';
import { api } from '../api/client';
import * as extensionBridge from '../utils/extension-bridge';

vi.mock('../api/client', () => ({
  api: {
    createExtensionHandoffCode: vi.fn(),
  },
}));

describe('ExtensionDownloadView', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('displays release metadata, zip download link, and truthful error if metadata fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          version: '1.0.0',
          extensionId: 'bdkbkphbladciffajpifhehagajcglpi',
          sizeBytes: 131072,
          builtAt: '2026-12-07T10:00:00.000Z',
        }),
      }),
    );

    const { rerender } = render(<ExtensionDownloadView user={null} onRequestSignIn={vi.fn()} />);

    expect(
      await screen.findByText(/Version 1\.0\.0 · 128 KB · ID bdkbkphbladciffajpifhehagajcglpi/i),
    ).toBeInTheDocument();

    const dl = screen.getByRole('link', { name: /Download Extension/i });
    expect(dl).toHaveAttribute('href', '/downloads/next-opportunity-extension.zip');
    expect(dl).toHaveAttribute('download', 'next-opportunity-extension.zip');

    // Error state surfaces real HTTP failure instead of fake version data
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }),
    );
    rerender(<ExtensionDownloadView key="err" user={null} onRequestSignIn={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/HTTP 404/i);
  });

  it('connects installed extension via one-time handoff code when signed in', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          version: '1.0.0',
          extensionId: 'bdkbkphbladciffajpifhehagajcglpi',
          sizeBytes: 131072,
          builtAt: '2026-12-07T10:00:00.000Z',
        }),
      }),
    );

    vi.spyOn(extensionBridge, 'pingExtension').mockResolvedValue({
      installed: true,
      version: '1.0.0',
    });
    vi.mocked(api.createExtensionHandoffCode).mockResolvedValue({
      code: 'f'.repeat(64),
      expiresAt: '2026-12-07T11:00:00.000Z',
    });
    const connectSpy = vi
      .spyOn(extensionBridge, 'connectExtensionWithCode')
      .mockResolvedValue({ id: 'u1', email: 'candidate@example.com' });

    render(
      <ExtensionDownloadView
        user={{ id: 'u1', email: 'candidate@example.com' }}
        onRequestSignIn={vi.fn()}
      />,
    );

    expect(
      await screen.findByText(/Extension detected in Chrome \(v1\.0\.0\)/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Connect Extension/i }));

    expect(
      await screen.findByText(/Extension connected as candidate@example\.com/i),
    ).toBeInTheDocument();
    expect(api.createExtensionHandoffCode).toHaveBeenCalledTimes(1);
    expect(connectSpy).toHaveBeenCalledWith('f'.repeat(64));
  });
});
