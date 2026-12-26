import {
  BYOK_HEADER_NAME,
  encodeByokHeader,
  NETWORK_OFFLINE_ERROR_MESSAGE,
  NETWORK_UNREACHABLE_ERROR_MESSAGE,
} from '@runglane/shared-types';
import { byokVaultStore } from '../crypto/byok-vault.store';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { api } from '../api/client';

describe('ApiClient security & single-flight session refresh', () => {
  beforeEach(() => {
    localStorage.clear();
    api.setToken(null);
    api.setRefreshToken(null);
    vi.restoreAllMocks();
  });

  it('verifies the submitted key even when another key is unlocked', async () => {
    api.setToken('jwt');
    vi.spyOn(byokVaultStore, 'getUnlockedCredentials').mockReturnValue({
      provider: 'gemini',
      apiKey: 'old-key',
    });
    const credentials = { provider: 'gemini', apiKey: 'submitted-key' } as const;
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { valid: true, provider: 'gemini', model: 'gemini-2.5-flash' },
      }),
    );
    await api.verifyByokKey(credentials);
    expect(request.mock.calls[0][1]?.headers).toMatchObject({
      [BYOK_HEADER_NAME]: encodeByokHeader(credentials),
    });
  });

  it('never writes accessToken or refreshToken to localStorage', () => {
    api.setToken('access-secret-jwt');
    api.setRefreshToken('refresh-secret-token');

    expect(api.getToken()).toBe('access-secret-jwt');
    expect(api.getRefreshToken()).toBe('refresh-secret-token');
    expect(localStorage.getItem('no_access_token')).toBeNull();
    expect(localStorage.getItem('no_refresh_token')).toBeNull();
  });

  it('deduplicates concurrent 401 refresh calls via a single /auth/refresh flight', async () => {
    api.setToken('expired-jwt');
    let refreshCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 10));
        return new Response(
          JSON.stringify({
            success: true,
            data: { accessToken: 'fresh-jwt', refreshToken: 'fresh-refresh' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (refreshCalls === 0) {
        return new Response(JSON.stringify({ success: false, message: 'Expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: { id: 'user-1', name: 'Alex' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    const [p1, p2] = await Promise.all([api.getProfile(), api.getProfile()]);
    expect(p1).toEqual({ id: 'user-1', name: 'Alex' });
    expect(p2).toEqual({ id: 'user-1', name: 'Alex' });
    expect(refreshCalls).toBe(1);
  });

  it('calls POST /auth/logout with credentials and clears memory tokens on logout()', async () => {
    api.setToken('jwt-1');
    api.setRefreshToken('ref-1');
    localStorage.setItem('no_user', JSON.stringify({ id: 'user-1' }));

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: true, data: { message: 'ok' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await api.logout();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/logout'),
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
    expect(api.getToken()).toBeNull();
    expect(api.getRefreshToken()).toBeNull();
    expect(localStorage.getItem('no_user')).toBeNull();
  });

  it('resolves HTTP 204 No Content without throwing JSON parse errors on DELETE endpoints', async () => {
    api.setToken('jwt-1');
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.deleteExperience('exp-1')).resolves.toBeUndefined();
    await expect(api.deleteDocument('doc-1')).resolves.toBeUndefined();
    await expect(api.deleteEducation('edu-1')).resolves.toBeUndefined();
    await expect(api.deleteCertification('cert-1')).resolves.toBeUndefined();
    await expect(api.deleteLanguage('lang-1')).resolves.toBeUndefined();
    await expect(api.deleteApplicationAnswer('ans-1')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('unwraps ranked jobs page metadata and rejects responses missing meta.total', async () => {
    api.setToken('jwt-1');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            success: true,
            data: [{ id: 's1', jobId: 'j1' }],
            meta: { total: 42, limit: 20, offset: 0, hasMore: true },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            success: true,
            data: [{ id: 's1', jobId: 'j1' }],
          }),
        ),
    );

    const page = await api.getRankedJobs({ limit: 20, offset: 0 });
    expect(page).toEqual({
      items: [{ id: 's1', jobId: 'j1' }],
      total: 42,
      limit: 20,
      offset: 0,
      hasMore: true,
    });

    await expect(api.getRankedJobs({ limit: 20, offset: 0 })).rejects.toThrow(
      /without total metadata/i,
    );
  });

  it('serializes combinable ranked job filters in query string', async () => {
    api.setToken('jwt-1');
    const fetchMock = vi.fn().mockResolvedValueOnce(
      Response.json({
        success: true,
        data: [],
        meta: { total: 0, limit: 20, offset: 0, hasMore: false },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await api.getRankedJobs({
      minScore: 0.8,
      workModes: ['remote', 'hybrid'],
      seniority: ['senior', 'lead'],
      postedWithin: '7d',
      confirmedSponsorOnly: true,
      limit: 20,
      offset: 0,
    });

    const requestedUrl = String(fetchMock.mock.calls[0][0]);
    expect(requestedUrl).toContain('minScore=0.8');
    expect(requestedUrl).toContain('workModes=remote%2Chybrid');
    expect(requestedUrl).toContain('seniority=senior%2Clead');
    expect(requestedUrl).toContain('postedWithin=7d');
    expect(requestedUrl).toContain('confirmedSponsorOnly=true');
  });

  it('supports unwrapped GET /health responses in checkHealth()', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 'ok',
            info: { database: { status: 'up' } },
            error: {},
            details: { database: { status: 'up' } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.checkHealth()).resolves.toMatchObject({
      status: 'ok',
      info: { database: { status: 'up' } },
    });
  });

  it('surfaces Zod issues[] details and safely handles non-JSON /auth/refresh failures', async () => {
    const issueFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: false,
            statusCode: 400,
            message: 'Validation failed',
            issues: [
              { path: 'rankingWeights', message: 'Weights must total 100%' },
              { path: 'limit', message: 'Must be >= 1' },
            ],
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', issueFetch);

    await expect(api.updatePreferences({})).rejects.toThrow(
      /rankingWeights.*Weights must total 100%/i,
    );

    const htmlErrorFetch = vi.fn(
      async () =>
        new Response('<html>502 Bad Gateway</html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
    );
    vi.stubGlobal('fetch', htmlErrorFetch);

    await expect(api.refreshTokens()).rejects.toThrow(/Could not refresh access token/i);
  });

  it('URL-encodes dynamic path IDs across client endpoints', async () => {
    api.setToken('jwt-1');
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input));
        return new Response(JSON.stringify({ success: true, data: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const dirtyId = 'id/with spaces?x=1';
    await api.extractDocument(dirtyId);
    await api.applyExtraction(dirtyId, {} as any);
    await api.updateApplication(dirtyId, {} as any);
    await api.deleteApplication(dirtyId);
    await api.translateJob(dirtyId);
    await api.listJobNotes(dirtyId);
    await api.createJobNote(dirtyId, { content: 'Note' });
    await api.updateJobNote(dirtyId, dirtyId, { content: 'Edited' });
    await api.deleteJobNote(dirtyId, dirtyId);
    await api.tailorPitch(dirtyId);
    await api.generateCoverLetter(dirtyId);
    await api.generateTailoredResume(dirtyId);
    await api.deleteEducation(dirtyId);
    await api.deleteCertification(dirtyId);
    await api.deleteLanguage(dirtyId);

    for (const calledUrl of urls) {
      expect(calledUrl).toContain(encodeURIComponent(dirtyId));
    }
  });

  it('downloads PDF binaries with Content-Disposition filename parsing', async () => {
    api.setToken('jwt-1');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Disposition': 'attachment; filename="cover-letter-jember.pdf"',
            },
          }),
      ),
    );

    const downloaded = await api.downloadCoverLetterPdf('job-1');
    expect(downloaded.fileName).toBe('cover-letter-jember.pdf');
    expect(downloaded.blob.size).toBe(4);
  });

  it('throws when POST /auth/logout returns non-2xx or fails over network while clearing local tokens', async () => {
    api.setToken('jwt-1');
    api.setRefreshToken('ref-1');
    localStorage.setItem('no_user', JSON.stringify({ id: 'u1' }));

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Server error', { status: 500 })),
    );

    await expect(api.logout()).rejects.toThrow(/logout|session/i);
    expect(api.getToken()).toBeNull();
    expect(api.getRefreshToken()).toBeNull();
    expect(localStorage.getItem('no_user')).toBeNull();
  });

  it('maps browser network fetch failures to plain user-facing messages across ApiClient methods', async () => {
    const origOnLine = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');
    const setOnLine = (value: boolean) => {
      Object.defineProperty(window.navigator, 'onLine', {
        configurable: true,
        get: () => value,
      });
    };

    try {
      setOnLine(true);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('Failed to fetch');
        }),
      );

      await expect(api.getProfile()).rejects.toThrow(NETWORK_UNREACHABLE_ERROR_MESSAGE);
      await expect(api.downloadCoverLetterPdf('job-1')).rejects.toThrow(
        NETWORK_UNREACHABLE_ERROR_MESSAGE,
      );
      await expect(api.refreshTokens()).rejects.toThrow(NETWORK_UNREACHABLE_ERROR_MESSAGE);
      await expect(api.checkHealth()).rejects.toThrow(NETWORK_UNREACHABLE_ERROR_MESSAGE);
      await expect(api.logout()).rejects.toThrow(NETWORK_UNREACHABLE_ERROR_MESSAGE);

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('Load failed');
        }),
      );
      await expect(api.getProfile()).rejects.toThrow(NETWORK_UNREACHABLE_ERROR_MESSAGE);

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('NetworkError when attempting to fetch resource.');
        }),
      );
      await expect(api.getProfile()).rejects.toThrow(NETWORK_UNREACHABLE_ERROR_MESSAGE);

      setOnLine(false);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('Failed to fetch');
        }),
      );
      await expect(api.getProfile()).rejects.toThrow(NETWORK_OFFLINE_ERROR_MESSAGE);

      // Non-network TypeErrors remain unmasked
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          throw new TypeError('Cannot read properties of undefined');
        }),
      );
      await expect(api.getProfile()).rejects.toThrow('Cannot read properties of undefined');
    } finally {
      if (origOnLine) {
        Object.defineProperty(window.navigator, 'onLine', origOnLine);
      }
      vi.unstubAllGlobals();
    }
  });
});
