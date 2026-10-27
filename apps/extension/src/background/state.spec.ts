import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getTabState, setTabState, clearTabState } from './index';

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
});
