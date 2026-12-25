import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ExtensionDownloadView } from '../components/ExtensionDownloadView';
import { api } from '../api/client';
import * as extensionBridge from '../utils/extension-bridge';
import { detectExtensionVariant } from '../utils/extension-bridge';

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

  it('detects local vs cloud build variant from hostname', () => {
    expect(detectExtensionVariant('localhost')).toBe('local');
    expect(detectExtensionVariant('127.0.0.1')).toBe('local');
    expect(detectExtensionVariant('[::1]')).toBe('local');
    expect(detectExtensionVariant('runglane.vercel.app')).toBe('cloud');
  });

  it('auto-selects local on loopback, supports switching to cloud, and surfaces missing build errors', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/downloads/extension-meta-local.json') {
        return {
          ok: true,
          json: async () => ({
            variant: 'local',
            version: '1.0.0',
            extensionId: 'bdkbkphbladciffajpifhehagajcglpi',
            apiOrigin: 'http://localhost:3000',
            sizeBytes: 131072,
            builtAt: '2026-12-07T10:00:00.000Z',
          }),
        };
      }
      return {
        ok: false,
        status: 404,
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ExtensionDownloadView user={null} onRequestSignIn={vi.fn()} />);

    expect(
      await screen.findByText(/Version 1\.0\.0 · 128 KB · ID bdkbkphbladciffajpifhehagajcglpi/i),
    ).toBeInTheDocument();

    const dl = screen.getByRole('link', { name: /Download Extension/i });
    expect(dl).toHaveAttribute('href', '/downloads/runglane-extension-local.zip');
    expect(dl).toHaveAttribute('download', 'runglane-extension-local.zip');
    expect(fetchMock).toHaveBeenCalledWith('/downloads/extension-meta-local.json', {
      cache: 'no-store',
    });

    // Switching to cloud fetches the cloud manifest and surfaces HTTP 404 honestly without falling back
    fireEvent.click(screen.getByText('Build details and other versions'));
    fireEvent.click(screen.getByRole('button', { name: /^Cloud$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/cloud.*HTTP 404/i);
    expect(screen.getByRole('button', { name: /Build Unavailable/i })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledWith('/downloads/extension-meta-cloud.json', {
      cache: 'no-store',
    });
  });

  it('surfaces a clear error when SPA fallback serves HTML instead of JSON for a missing build', async () => {
    vi.stubGlobal('location', { ...window.location, hostname: 'app.example.com' });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) => (name.toLowerCase() === 'content-type' ? 'text/html' : null),
      },
      json: async () => {
        throw new SyntaxError("Unexpected token '<'");
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ExtensionDownloadView user={null} onRequestSignIn={vi.fn()} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/cloud/i);
    expect(alert).toHaveTextContent(/unavailable/i);
    expect(screen.getByRole('button', { name: /Build Unavailable/i })).toBeDisabled();
  });

  it('blocks a download when metadata identifies a different extension', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ extensionId: 'wrong' }) }),
    );
    render(<ExtensionDownloadView user={null} onRequestSignIn={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/doesn't match/);
    expect(screen.queryByRole('link', { name: /Download Extension/i })).toBeNull();
  });
  it('auto-selects cloud variant when served from a non-loopback host', async () => {
    vi.stubGlobal('location', { ...window.location, hostname: 'app.example.com' });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        variant: 'cloud',
        version: '1.0.0',
        extensionId: 'bdkbkphbladciffajpifhehagajcglpi',
        apiOrigin: 'https://api.example.com',
        sizeBytes: 131072,
        builtAt: '2026-12-07T10:00:00.000Z',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ExtensionDownloadView user={null} onRequestSignIn={vi.fn()} />);

    const dl = await screen.findByRole('link', { name: /Download Extension/i });
    expect(dl).toHaveAttribute('href', '/downloads/runglane-extension-cloud.zip');
    expect(dl).toHaveAttribute('download', 'runglane-extension-cloud.zip');
    expect(fetchMock).toHaveBeenCalledWith('/downloads/extension-meta-cloud.json', {
      cache: 'no-store',
    });
  });

  it('connects installed extension via one-time handoff code when signed in', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          variant: 'local',
          version: '1.0.0',
          extensionId: 'bdkbkphbladciffajpifhehagajcglpi',
          apiOrigin: 'http://localhost:3000',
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

  it('syncs active BYOK vault alongside auth handoff when connecting extension', async () => {
    const { byokVaultStore } = await import('../crypto/byok-vault.store');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          variant: 'local',
          version: '1.0.0',
          extensionId: 'bdkbkphbladciffajpifhehagajcglpi',
          apiOrigin: 'http://localhost:3000',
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
      code: 'e'.repeat(64),
      expiresAt: '2026-12-07T11:00:00.000Z',
    });
    vi.spyOn(extensionBridge, 'connectExtensionWithCode').mockResolvedValue({
      id: 'u1',
      email: 'candidate@example.com',
    });
    vi.spyOn(byokVaultStore, 'exportForExtension').mockResolvedValue({
      mode: 'device',
      credentials: { provider: 'gemini', apiKey: 'AIzaSyncKey', model: 'gemini-2.5-flash' },
    });
    const syncSpy = vi.spyOn(extensionBridge, 'syncExtensionByok').mockResolvedValue({
      unlocked: true,
      hasVault: true,
      mode: 'device',
      provider: 'gemini',
      model: 'gemini-2.5-flash',
    });

    render(
      <ExtensionDownloadView
        user={{ id: 'u1', email: 'candidate@example.com' }}
        onRequestSignIn={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Connect Extension/i }));

    expect(
      await screen.findByText(/Extension connected as candidate@example\.com \(AI key synced\)\./i),
    ).toBeInTheDocument();
    syncSpy.mockRejectedValueOnce(new Error('Key sync timed out'));
    fireEvent.click(screen.getByRole('button', { name: /Connect Extension/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Key sync timed out');
    expect(screen.getByText(/Extension connected as candidate/i)).not.toHaveTextContent(
      'AI key synced',
    );
    expect(syncSpy).toHaveBeenCalledWith({
      mode: 'device',
      credentials: { provider: 'gemini', apiKey: 'AIzaSyncKey', model: 'gemini-2.5-flash' },
    });
  });

  it('shows a plain user-facing message when extension metadata fetch fails over network', async () => {
    const { NETWORK_UNREACHABLE_ERROR_MESSAGE } = await import('@runglane/shared-types');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    vi.spyOn(extensionBridge, 'pingExtension').mockResolvedValue({ installed: false });

    render(<ExtensionDownloadView user={null} onRequestSignIn={vi.fn()} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(NETWORK_UNREACHABLE_ERROR_MESSAGE);
    expect(alert).not.toHaveTextContent(/failed to fetch|localhost|https?:\/\//i);
  });
});
