import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  NETWORK_OFFLINE_ERROR_MESSAGE,
  NETWORK_UNREACHABLE_ERROR_MESSAGE,
} from '@runglane/shared-types';
import {
  getTabState,
  setTabState,
  clearTabState,
  handleRuntimeMessage,
  handleExternalRuntimeMessage,
} from './index';
import { getSessionStorage, registerFormFrame, discoverTabFrameIds } from './tab-state.store';
import { handleScanTabAutofill } from './autofill-relay.service';
import { authorizedExtensionFetch } from './auth-session.service';

describe('Background Session State Store', () => {
  let mockStorageData: Record<string, any> = {};

  beforeEach(() => {
    mockStorageData = {};
    (globalThis as any).chrome = {
      storage: {
        session: {
          get: vi.fn((keys: string[], cb: (res: any) => void) => {
            const result: Record<string, any> = {};
            for (const k of keys) {
              if (mockStorageData[k] !== undefined) {
                result[k] = mockStorageData[k];
              }
            }
            cb(result);
          }),
          set: vi.fn((items: Record<string, any>, cb?: () => void) => {
            Object.assign(mockStorageData, items);
            if (cb) cb();
          }),
          remove: vi.fn((keys: string[], cb?: () => void) => {
            for (const k of keys) {
              delete mockStorageData[k];
            }
            if (cb) cb();
          }),
        },
      },
      sidePanel: {
        setPanelBehavior: vi.fn().mockResolvedValue(undefined),
      },
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
      },
      tabs: {
        onRemoved: { addListener: vi.fn() },
      },
    };
  });

  it('should initialize empty state for unrecorded tab', async () => {
    const state = await getTabState(42);
    expect(state).toBeNull();
  });

  it('should persist and merge tab session state', async () => {
    await setTabState(42, {
      status: 'detected',
      url: 'https://boards.greenhouse.io/stripe/jobs/123',
    });

    let state = await getTabState(42);
    expect(state?.tabId).toBe(42);
    expect(state?.status).toBe('detected');
    expect(state?.url).toBe('https://boards.greenhouse.io/stripe/jobs/123');

    // Update with ranking status
    await setTabState(42, {
      status: 'ranking',
    });

    state = await getTabState(42);
    expect(state?.status).toBe('ranking');
    expect(state?.url).toBe('https://boards.greenhouse.io/stripe/jobs/123');
  });

  it('should clean up tab state on tab removal', async () => {
    await setTabState(99, { status: 'completed' });
    expect(await getTabState(99)).not.toBeNull();

    await clearTabState(99);
    expect(await getTabState(99)).toBeNull();
  });

  it('should clear saveResult and ranking when setting state for a different job', async () => {
    // 1. Initial job evaluated and ranked
    await setTabState(10, {
      status: 'completed',
      url: 'https://www.linkedin.com/jobs/view/111/',
      detection: {
        isJobPage: true,
        confidence: 95,
        job: {
          canonicalUrl: 'https://www.linkedin.com/jobs/view/111/',
          sourceJobId: '111',
          title: 'Frontend Engineer',
          company: 'Acme Corp',
          confidence: 95,
          extractor: 'adapter',
        },
        reasons: [],
      },
      saveResult: {
        success: true,
        job: {
          id: 'job-1',
          canonicalUrl: 'https://www.linkedin.com/jobs/view/111/',
          title: 'Frontend Engineer',
          company: 'Acme Corp',
          ownerUserId: 'user-1',
          isNew: false,
        },
        ranking: {
          rankingVersion: '1.0',
          score: 0.88,
          verdict: 'STRONG_MATCH',
          explanation: 'Great match for frontend engineering',
          matchedSkills: ['React', 'TypeScript'],
          missingSkills: [],
        },
      },
      isFromDb: false,
    });

    let state = await getTabState(10);
    expect(state?.saveResult).not.toBeNull();
    expect(state?.saveResult?.ranking?.score).toBe(0.88);

    // 2. User changes job on LinkedIn to job 222
    // State is updated with saveResult: null for the new job
    await setTabState(10, {
      status: 'detected',
      url: 'https://www.linkedin.com/jobs/view/222/',
      detection: {
        isJobPage: true,
        confidence: 95,
        job: {
          canonicalUrl: 'https://www.linkedin.com/jobs/view/222/',
          sourceJobId: '222',
          title: 'Staff Platform Architect',
          company: 'Globex Corp',
          confidence: 95,
          extractor: 'adapter',
        },
        reasons: [],
      },
      saveResult: null,
      isFromDb: false,
    });

    state = await getTabState(10);
    expect(state?.detection?.job?.sourceJobId).toBe('222');
    expect(state?.detection?.job?.title).toBe('Staff Platform Architect');
    expect(state?.saveResult).toBeNull();
    expect(state?.isFromDb).toBe(false);
    expect(state?.status).toBe('detected');
  });

  it('returns false for unknown messages and handles offline fetch cleanly in JOB_PAGE_UPDATED', async () => {
    const unknownResp = vi.fn();
    expect(handleRuntimeMessage({ type: 'UNKNOWN_MESSAGE' }, {}, unknownResp)).toBe(false);
    expect(unknownResp).not.toHaveBeenCalled();

    const pingResp = vi.fn();
    expect(handleRuntimeMessage({ type: 'PING' }, {}, pingResp)).toBe(false);
    expect(pingResp).toHaveBeenCalledWith({ status: 'PONG' });

    // Simulate offline API server during passive JOB_PAGE_UPDATED lookup
    (globalThis as any).chrome.storage.local = {
      get: vi
        .fn()
        .mockResolvedValue({ accessToken: 'test-token', apiUrl: 'http://localhost:3000' }),
    };
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    try {
      const jobPayload = {
        canonicalUrl: 'https://boards.greenhouse.io/acme/jobs/77',
        sourceJobId: '77',
        title: 'Backend Engineer',
        company: 'Acme',
        confidence: 95,
        extractor: 'adapter' as const,
      };

      const updateResp = await new Promise<any>((resolve) => {
        const isAsync = handleRuntimeMessage(
          {
            type: 'JOB_PAGE_UPDATED',
            url: jobPayload.canonicalUrl,
            data: { isJobPage: true, confidence: 95, job: jobPayload, reasons: [] },
          },
          { tab: { id: 7, url: jobPayload.canonicalUrl } as chrome.tabs.Tab },
          resolve,
        );
        expect(isAsync).toBe(true);
      });
      expect(updateResp).toEqual({ success: true });

      const statusResp = await new Promise<any>((resolve) => {
        const isAsync = handleRuntimeMessage(
          { type: 'CHECK_JOB_STATUS', tabId: 7, job: jobPayload },
          {},
          resolve,
        );
        expect(isAsync).toBe(true);
      });
      expect(statusResp).toEqual({
        success: false,
        error: NETWORK_UNREACHABLE_ERROR_MESSAGE,
      });

      globalThis.fetch = vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ message: 'Lookup unavailable' }), { status: 503 }),
        );
      const failed = await new Promise((resolve) => {
        handleRuntimeMessage({ type: 'CHECK_JOB_STATUS', tabId: 7, job: jobPayload }, {}, resolve);
      });
      expect(failed).toEqual({ success: false, error: 'Lookup unavailable' });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('distinguishes a disabled feedback feature from a failed request', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{"data":{"enabled":false}}'))
      .mockResolvedValueOnce(new Response('Unavailable', { status: 503 }));
    const config = () =>
      new Promise((resolve) => {
        handleRuntimeMessage({ type: 'GET_FEEDBACK_CONFIG' }, {}, resolve);
      });
    try {
      expect(await config()).toEqual({ success: true, data: { enabled: false } });
      expect(await config()).toEqual({ success: false, error: expect.stringContaining('503') });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('does not record sent outreach from a page click observation', () => {
    const reply = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      expect(
        handleRuntimeMessage(
          {
            type: 'OUTREACH_SEND_OBSERVED',
            kind: 'connect_sent',
            profile: { fullName: 'Recipient' },
          },
          { tab: { id: 7 } as chrome.tabs.Tab },
          reply,
        ),
      ).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('rejects UI-privileged messages sent from content-script tabs', async () => {
    const resp = await new Promise<any>((resolve) => {
      const isAsync = handleRuntimeMessage(
        { type: 'EXECUTE_TAB_AUTOFILL', tabId: 7, instructions: [] },
        { tab: { id: 7 } as chrome.tabs.Tab },
        resolve,
      );
      expect(isAsync).toBe(false);
    });
    expect(resp).toEqual({ success: false, error: 'Unauthorized sender context' });
  });

  it('deduplicates concurrent 401 refreshTokens calls and clears session on 401 refresh rejection', async () => {
    const localData: Record<string, any> = {
      accessToken: 'expired-jwt',
      refreshToken: 'ref-1',
      userId: 'u1',
      userEmail: 'u1@example.com',
    };
    await setTabState(7, { status: 'detected' });
    mockStorageData['autofill_profile_bundle'] = { email: 'u1@example.com' };

    (globalThis as any).chrome.storage.local = {
      get: vi.fn(async (keys: string[]) => {
        const out: Record<string, any> = {};
        for (const k of keys) out[k] = localData[k];
        return out;
      }),
      set: vi.fn(async (items: Record<string, any>) => {
        Object.assign(localData, items);
      }),
      remove: vi.fn((keys: string[], cb?: () => void) => {
        for (const k of keys) delete localData[k];
        if (cb) cb();
      }),
    };

    const origFetch = globalThis.fetch;
    let refreshCount = 0;
    let resolveRefresh!: (val: Response) => void;

    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
      const target = String(url);
      if (target.endsWith('/auth/refresh')) {
        refreshCount += 1;
        return new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      return Promise.resolve({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Expired' }),
      } as Response);
    }) as typeof fetch;

    try {
      const p1 = authorizedExtensionFetch('/outreach/queue', {}, { requireAuth: true }).catch(
        (err) => err,
      );
      const p2 = authorizedExtensionFetch(
        '/autofill/profile-bundle',
        {},
        { strictJwt: true, requireAuth: true },
      ).catch((err) => err);

      await vi.waitFor(() => {
        expect(refreshCount).toBe(1);
        expect(resolveRefresh).toBeDefined();
      });

      resolveRefresh({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Invalid refresh token' }),
      } as Response);

      const [err1, err2] = await Promise.all([p1, p2]);
      expect(err1).toBeInstanceOf(Error);
      expect((err1 as Error).message).toContain('session has expired');
      expect(err2).toBeInstanceOf(Error);
      expect((err2 as Error).message).toContain('session has expired');
      expect(localData.accessToken).toBeUndefined();
      expect(localData.refreshToken).toBeUndefined();
      expect(mockStorageData['autofill_profile_bundle']).toBeUndefined();
      expect(mockStorageData['tab_state_7']).toBeUndefined();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('preserves auth session and surfaces transient error when /auth/refresh returns 429 or 500', async () => {
    const localData: Record<string, any> = {
      accessToken: 'expired-jwt',
      refreshToken: 'ref-1',
      userId: 'u1',
      userEmail: 'u1@example.com',
    };

    (globalThis as any).chrome.storage.local = {
      get: vi.fn(async (keys: string[]) => {
        const out: Record<string, any> = {};
        for (const k of keys) out[k] = localData[k];
        return out;
      }),
      set: vi.fn(async (items: Record<string, any>) => {
        Object.assign(localData, items);
      }),
      remove: vi.fn((keys: string[], cb?: () => void) => {
        for (const k of keys) delete localData[k];
        if (cb) cb();
      }),
    };

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((url: RequestInfo | URL) => {
      if (String(url).endsWith('/auth/refresh')) {
        return Promise.resolve({
          ok: false,
          status: 429,
          json: async () => ({ message: 'Too Many Requests' }),
        } as Response);
      }
      return Promise.resolve({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Expired' }),
      } as Response);
    }) as typeof fetch;

    try {
      const err = await authorizedExtensionFetch(
        '/jobs/user-ingest',
        { method: 'POST' },
        { requireAuth: true },
      ).catch((e) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toContain('Too many authentication refresh attempts');
      expect((err as Error).message).not.toContain('session has expired');
      expect(localData.refreshToken).toBe('ref-1');
      expect(localData.userEmail).toBe('u1@example.com');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('reuses newly rotated accessToken when a slower concurrent 401 resolves after refresh completed', async () => {
    const localData: Record<string, any> = {
      accessToken: 'expired-jwt',
      refreshToken: 'ref-1',
      userId: 'u1',
      userEmail: 'u1@example.com',
    };

    (globalThis as any).chrome.storage.local = {
      setAccessLevel: vi.fn().mockResolvedValue(undefined),
      get: vi.fn(async (keys: string[]) => {
        const out: Record<string, any> = {};
        for (const k of keys) out[k] = localData[k];
        return out;
      }),
      set: vi.fn(async (items: Record<string, any>) => {
        Object.assign(localData, items);
      }),
      remove: vi.fn((keys: string[], cb?: () => void) => {
        for (const k of keys) delete localData[k];
        if (cb) cb();
      }),
    };

    const origFetch = globalThis.fetch;
    let refreshCount = 0;
    let resolveSlow401!: (val: Response) => void;

    globalThis.fetch = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      const authHeader = (init?.headers as Record<string, string> | undefined)?.['Authorization'];
      if (target.endsWith('/auth/refresh')) {
        refreshCount += 1;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            data: { accessToken: 'fresh-jwt', refreshToken: 'ref-2' },
          }),
        } as Response);
      }
      if (authHeader === 'Bearer fresh-jwt') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ ok: true }),
        } as Response);
      }
      if (target.endsWith('/slow-endpoint')) {
        return new Promise<Response>((resolve) => {
          resolveSlow401 = resolve;
        });
      }
      return Promise.resolve({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Expired' }),
      } as Response);
    }) as typeof fetch;

    try {
      const fastPromise = authorizedExtensionFetch('/fast-endpoint', {}, { requireAuth: true });
      const slowPromise = authorizedExtensionFetch('/slow-endpoint', {}, { requireAuth: true });

      const fastResult = await fastPromise;
      expect(fastResult).toEqual({ ok: true });
      expect(refreshCount).toBe(1);

      resolveSlow401({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Expired' }),
      } as Response);

      const slowResult = await slowPromise;
      expect(slowResult).toEqual({ ok: true });
      expect(refreshCount).toBe(1);
      expect(localData.refreshToken).toBe('ref-2');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('calls POST /auth/logout and clears session storage on LOGOUT message', async () => {
    const localData: Record<string, any> = {
      accessToken: 'jwt-1',
      refreshToken: 'ref-logout',
      userId: 'u1',
      userEmail: 'u1@example.com',
      connectedWebUrl: 'http://localhost:15173',
    };
    await setTabState(11, { status: 'completed' });

    (globalThis as any).chrome.storage.local = {
      get: vi.fn(async (keys: string[]) => {
        const out: Record<string, any> = {};
        for (const k of keys) out[k] = localData[k];
        return out;
      }),
      remove: vi.fn((keys: string[], cb?: () => void) => {
        for (const k of keys) delete localData[k];
        if (cb) cb();
      }),
    };

    const origFetch = globalThis.fetch;
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    globalThis.fetch = fetchMock as typeof fetch;

    try {
      const resp = await new Promise<any>((resolve) => {
        const isAsync = handleRuntimeMessage({ type: 'LOGOUT' }, {}, resolve);
        expect(isAsync).toBe(true);
      });
      expect(resp).toEqual({ success: true });
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:3000/auth/logout',
        expect.objectContaining({
          method: 'POST',
          credentials: 'omit',
          body: JSON.stringify({ refreshToken: 'ref-logout' }),
        }),
      );
      expect(localData.accessToken).toBeUndefined();
      expect(localData.refreshToken).toBeUndefined();
      expect(localData.connectedWebUrl).toBeUndefined();
      expect(mockStorageData['tab_state_11']).toBeUndefined();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('validates sender origin (including custom loopback ports) and exchanges handoff code in handleExternalRuntimeMessage', async () => {
    const localData: Record<string, any> = {};
    (globalThis as any).chrome.storage.local = {
      setAccessLevel: vi.fn().mockResolvedValue(undefined),
      set: vi.fn(async (items: Record<string, any>) => {
        Object.assign(localData, items);
      }),
    };

    const evilResp = await new Promise<any>((resolve) => {
      const isAsync = handleExternalRuntimeMessage(
        { type: 'PING_EXTENSION' },
        { origin: 'https://evil.example.com' } as chrome.runtime.MessageSender,
        resolve,
      );
      expect(isAsync).toBe(false);
    });
    expect(evilResp).toEqual({ success: false, error: 'Unauthorized web origin' });

    const pingResp = await new Promise<any>((resolve) => {
      const isAsync = handleExternalRuntimeMessage(
        { type: 'PING_EXTENSION' },
        { origin: 'http://127.0.0.1:5173' } as chrome.runtime.MessageSender,
        resolve,
      );
      expect(isAsync).toBe(false);
    });
    expect(pingResp?.success).toBe(true);
    expect(pingResp?.data?.installed).toBe(true);

    const origFetch = globalThis.fetch;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          accessToken: 'ext-jwt',
          refreshToken: 'ext-ref',
          user: { id: 'u-handoff', email: 'handoff@example.com' },
        },
      }),
    });
    globalThis.fetch = fetchMock as typeof fetch;

    try {
      const connectResp = await new Promise<any>((resolve) => {
        const isAsync = handleExternalRuntimeMessage(
          { type: 'CONNECT_EXTENSION_WITH_CODE', code: 'x'.repeat(32) },
          { origin: 'http://localhost:5174' } as chrome.runtime.MessageSender,
          resolve,
        );
        expect(isAsync).toBe(true);
      });
      expect(connectResp).toEqual({
        success: true,
        data: { id: 'u-handoff', email: 'handoff@example.com' },
      });
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:3000/auth/extension-exchange',
        expect.objectContaining({
          method: 'POST',
          credentials: 'omit',
        }),
      );
      expect(localData.accessToken).toBe('ext-jwt');
      expect(localData.refreshToken).toBe('ext-ref');
      expect(localData.userEmail).toBe('handoff@example.com');
      expect(localData.connectedWebUrl).toBe('http://localhost:5174');

      // Arbitrary unconfigured loopback ports must be rejected
      const roguePortResp = await new Promise<any>((resolve) => {
        const isAsync = handleExternalRuntimeMessage(
          { type: 'CONNECT_EXTENSION_WITH_CODE', code: 'x'.repeat(32) },
          { origin: 'http://localhost:9999' } as chrome.runtime.MessageSender,
          resolve,
        );
        expect(isAsync).toBe(false);
      });
      expect(roguePortResp).toEqual({ success: false, error: 'Unauthorized web origin' });

      const syncByokResp = await new Promise<any>((resolve) => {
        const isAsync = handleExternalRuntimeMessage(
          {
            type: 'SYNC_EXTENSION_BYOK',
            payload: {
              mode: 'device',
              credentials: {
                provider: 'gemini',
                apiKey: 'AIzaBridgeSynced12345',
                model: 'gemini-2.5-flash',
              },
            },
          },
          { origin: 'http://localhost:5173' } as chrome.runtime.MessageSender,
          resolve,
        );
        expect(isAsync).toBe(true);
      });
      expect(syncByokResp?.success).toBe(true);
      expect(syncByokResp?.data?.unlocked).toBe(true);
      expect(syncByokResp?.data?.provider).toBe('gemini');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('rejects JOB_PAGE_UPDATED and PROFILE_PAGE_UPDATED sent from non-top iframes (frameId !== 0)', async () => {
    const jobResp = await new Promise<any>((resolve) => {
      const isAsync = handleRuntimeMessage(
        { type: 'JOB_PAGE_UPDATED', url: 'https://evil-iframe.com/job', data: { isJobPage: true } },
        { tab: { id: 8 } as chrome.tabs.Tab, frameId: 12 },
        resolve,
      );
      expect(isAsync).toBe(false);
    });
    expect(jobResp.success).toBe(false);

    const profResp = await new Promise<any>((resolve) => {
      const isAsync = handleRuntimeMessage(
        {
          type: 'PROFILE_PAGE_UPDATED',
          url: 'https://evil-iframe.com/profile',
          data: { isProfilePage: true },
        },
        { tab: { id: 8 } as chrome.tabs.Tab, frameId: 12 },
        resolve,
      );
      expect(isAsync).toBe(false);
    });
    expect(profResp.success).toBe(false);
  });

  it('never falls back to persistent chrome.storage.local when chrome.storage.session is absent', async () => {
    const localSet = vi.fn();
    (globalThis as any).chrome.storage = {
      local: {
        get: vi.fn((_k: any, cb: any) => cb({})),
        set: localSet,
        remove: vi.fn((_k: any, cb?: any) => cb?.()),
      },
    };

    const sessionStore = getSessionStorage();
    await setTabState(55, { status: 'detected', url: 'https://example.com' });
    expect(sessionStore).not.toBe((globalThis as any).chrome.storage.local);
    expect(localSet).not.toHaveBeenCalled();
  });

  it('does not dispatch AutofillProfileBundle PII to untrusted cross-origin generic iframes', async () => {
    const localData: Record<string, any> = { accessToken: 'valid-jwt' };
    (globalThis as any).chrome.storage.local = {
      get: vi.fn((_keys: string[], cb: any) => cb({ ...localData })),
    };
    (globalThis as any).chrome.tabs.get = vi.fn().mockResolvedValue({
      id: 77,
      url: 'https://company.com/careers/apply',
    });
    const dispatchedPayloads: Array<{ frameId: number; bundle: any }> = [];
    (globalThis as any).chrome.tabs.sendMessage = vi.fn(
      (_tabId: number, msg: any, opts: { frameId: number }, cb: any) => {
        if (msg.type === 'SCAN_APPLICATION_FORM') {
          dispatchedPayloads.push({ frameId: opts.frameId, bundle: msg.bundle });
          if (opts.frameId === 0) {
            cb({
              success: true,
              data: {
                frameOrigin: 'https://company.com',
                gate: {
                  isJobApplicationForm: false,
                  isAuthWall: false,
                  score: 0,
                  atsPlatform: 'generic',
                  reasons: [],
                },
                proposals: [],
              },
            });
          } else {
            cb({
              success: true,
              data: {
                frameOrigin: 'https://untrusted-widget.evil.com',
                gate: {
                  isJobApplicationForm: true,
                  isAuthWall: false,
                  score: 80,
                  atsPlatform: 'generic',
                  reasons: ['heuristic'],
                },
                proposals: [],
              },
            });
          }
        }
      },
    );

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          email: 'secret-candidate@example.com',
          autofillProfile: { firstName: 'Virat', mobilePhone: '+91-secret' },
          educations: [],
          certifications: [],
          languages: [],
          experiences: [],
        },
      }),
    }) as typeof fetch;

    try {
      await registerFormFrame(77, 9);
      const frames = await discoverTabFrameIds(77);
      expect(frames).toContain(9);

      const scanResult = await handleScanTabAutofill(77);
      expect(scanResult.gate?.isJobApplicationForm).toBe(false);
      expect(scanResult.proposals).toHaveLength(0);
      const untrustedSecondPass = dispatchedPayloads.filter(
        (d) => d.frameId === 9 && d.bundle !== null,
      );
      expect(untrustedSecondPass).toHaveLength(0);
      expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('blocks PII bundle dispatch to lookalike ATS hostnames and query-spoofed cross-origin iframes', async () => {
    const dispatched: Array<{ frameId: number; bundle: unknown }> = [];
    (globalThis as any).chrome.tabs.get = vi.fn(async () => ({
      id: 79,
      url: 'https://company.com/careers',
    }));
    (globalThis as any).chrome.tabs.sendMessage = vi.fn(
      (_tabId: number, msg: any, opts: { frameId: number }, cb: any) => {
        if (msg.type === 'SCAN_APPLICATION_FORM') {
          dispatched.push({ frameId: opts.frameId, bundle: msg.bundle });
          const spoofOrigins: Record<number, string> = {
            0: 'https://company.com',
            10: 'https://evilmyworkdayjobs.com',
            11: 'https://attacker.example',
          };
          const isSpoofFrame = opts.frameId === 10 || opts.frameId === 11;
          cb({
            success: true,
            data: {
              frameOrigin: spoofOrigins[opts.frameId],
              gate: {
                isJobApplicationForm: isSpoofFrame,
                isAuthWall: false,
                score: isSpoofFrame ? 90 : 0,
                atsPlatform: isSpoofFrame ? 'workday' : 'generic',
                reasons: ['Spoofed frame'],
              },
              proposals: [],
            },
          });
        }
      },
    );

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn();
    try {
      await registerFormFrame(79, 10);
      await registerFormFrame(79, 11);
      const scanResult = await handleScanTabAutofill(79);
      expect(scanResult.gate?.isJobApplicationForm).toBe(false);
      expect(dispatched.filter((d) => d.bundle !== null)).toHaveLength(0);
      expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('auto-syncs tab autofill state when REGISTER_FORM_FRAME fires after delayed SPA render', async () => {
    const zohoUrl =
      'https://xptsoftware.zohorecruit.in/jobs/Careers/26542000025120073/Senior-Full-Stack-Engineer-AI';
    await setTabState(88, {
      status: 'detected',
      url: zohoUrl,
      autofill: {
        gate: {
          isJobApplicationForm: false,
          isAuthWall: false,
          score: 0,
          atsPlatform: 'zohorecruit',
          reasons: ['No interactive form controls present on page'],
        },
        proposals: [],
        lastReport: null,
        canUndo: false,
      },
    });

    (globalThis as any).chrome.storage.local = {
      get: vi.fn((_keys: string[], cb: any) => cb({})),
    };
    (globalThis as any).chrome.tabs.get = vi.fn().mockResolvedValue({ id: 88, url: zohoUrl });
    (globalThis as any).chrome.tabs.sendMessage = vi.fn(
      (_tabId: number, msg: any, _opts: { frameId: number }, cb: any) => {
        if (msg.type === 'SCAN_APPLICATION_FORM') {
          cb({
            success: true,
            data: {
              frameOrigin: 'https://xptsoftware.zohorecruit.in',
              gate: {
                isJobApplicationForm: true,
                isAuthWall: false,
                score: 90,
                atsPlatform: 'zohorecruit',
                reasons: ['Verified ATS platform fingerprint (zohorecruit)'],
              },
              proposals: [],
            },
          });
        }
      },
    );

    const regResp = await new Promise<any>((resolve) => {
      const isAsync = handleRuntimeMessage(
        {
          type: 'REGISTER_FORM_FRAME',
          url: zohoUrl,
          gate: {
            isJobApplicationForm: true,
            isAuthWall: false,
            score: 90,
            atsPlatform: 'zohorecruit',
            reasons: ['Verified ATS platform fingerprint (zohorecruit)'],
          },
        },
        { tab: { id: 88, url: zohoUrl } as chrome.tabs.Tab, frameId: 0 },
        resolve,
      );
      expect(isAsync).toBe(true);
    });
    expect(regResp).toEqual({ success: true });

    await vi.waitFor(async () => {
      const updated = await getTabState(88);
      expect(updated?.autofill?.gate?.isJobApplicationForm).toBe(true);
      expect(updated?.autofill?.gate?.atsPlatform).toBe('zohorecruit');
    });
  });

  it('bounds stalled chrome.scripting.executeScript during discoverTabFrameIds', async () => {
    vi.useFakeTimers();
    try {
      (globalThis as any).chrome.scripting = {
        executeScript: vi.fn(() => new Promise(() => undefined)),
      };

      const framesPromise = discoverTabFrameIds(91);
      await vi.advanceTimersByTimeAsync(2600);
      const frames = await framesPromise;
      expect(frames).toEqual([0]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns async error response instead of throwing synchronously when BYOK_VERIFY_KEY credentials are invalid', async () => {
    const resp = await new Promise<any>((resolve) => {
      const isAsync = handleRuntimeMessage(
        {
          type: 'BYOK_VERIFY_KEY',
          credentials: { provider: 'gemini', apiKey: '' },
        },
        {},
        resolve,
      );
      expect(isAsync).toBe(true);
    });
    expect(resp.success).toBe(false);
    expect(resp.error).toMatch(/API key is required/i);
  });

  it('maps browser network fetch failures to plain user-facing messages in authorizedExtensionFetch', async () => {
    const origFetch = globalThis.fetch;
    const origOnLine = Object.getOwnPropertyDescriptor(globalThis.navigator, 'onLine');
    const setOnLine = (value: boolean) => {
      Object.defineProperty(globalThis.navigator, 'onLine', {
        configurable: true,
        get: () => value,
      });
    };

    try {
      setOnLine(true);
      globalThis.fetch = vi
        .fn()
        .mockRejectedValue(new TypeError('Failed to fetch')) as typeof fetch;

      await expect(authorizedExtensionFetch('/jobs/extension-ingest')).rejects.toThrow(
        NETWORK_UNREACHABLE_ERROR_MESSAGE,
      );

      setOnLine(false);
      await expect(authorizedExtensionFetch('/autofill/profile-bundle')).rejects.toThrow(
        NETWORK_OFFLINE_ERROR_MESSAGE,
      );

      // Preserve non-network errors verbatim
      globalThis.fetch = vi
        .fn()
        .mockRejectedValue(new TypeError('Unexpected state error')) as typeof fetch;
      await expect(authorizedExtensionFetch('/jobs/extension-ingest')).rejects.toThrow(
        'Unexpected state error',
      );
    } finally {
      globalThis.fetch = origFetch;
      if (origOnLine) {
        Object.defineProperty(globalThis.navigator, 'onLine', origOnLine);
      }
    }
  });
});
