import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getTabState,
  setTabState,
  clearTabState,
  handleRuntimeMessage,
  handleExternalRuntimeMessage,
} from './index';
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
      expect(statusResp).toEqual({ success: false, error: 'Failed to fetch' });
    } finally {
      globalThis.fetch = origFetch;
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
          { origin: 'http://localhost:15173' } as chrome.runtime.MessageSender,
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
      expect(localData.connectedWebUrl).toBe('http://localhost:15173');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
