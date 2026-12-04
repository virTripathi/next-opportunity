import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getTabState, setTabState, clearTabState, handleRuntimeMessage } from './index';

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
});
