import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BYOK_HEADER_NAME, decodeByokHeader } from '@runglane/shared-types';
import {
  deleteExtensionByokVault,
  getExtensionByokStatus,
  getUnlockedExtensionByok,
  lockExtensionByokVault,
  saveAndUnlockExtensionByok,
  saveDeviceBoundExtensionByok,
  syncExtensionByokFromWeb,
  unlockExtensionByok,
} from '../background/byok-vault.service';
import { getExtensionHeaders } from '../background/auth-session.service';

describe('Extension BYOK encrypted vault', () => {
  beforeEach(async () => {
    await deleteExtensionByokVault();
  });

  afterEach(() => {
    delete (globalThis as any).indexedDB;
    delete (globalThis as any).chrome;
    vi.useRealTimers();
  });

  it('encrypts API key at rest, unlocks into session memory, attaches header, and clears on lock', async () => {
    const initial = await getExtensionByokStatus();
    expect(initial.hasVault).toBe(false);
    expect(initial.unlocked).toBe(false);

    const saved = await saveAndUnlockExtensionByok(
      { provider: 'gemini', apiKey: 'AIzaExtensionTestKey123456', model: 'gemini-2.5-flash' },
      'ext-passphrase',
    );
    expect(saved.hasVault).toBe(true);
    expect(saved.unlocked).toBe(true);
    expect(saved.provider).toBe('gemini');

    const headers = await getExtensionHeaders({}, { accessTokenOverride: 'jwt-123' });
    expect(headers[BYOK_HEADER_NAME]).toBeTruthy();
    expect(decodeByokHeader(headers[BYOK_HEADER_NAME])).toEqual({
      provider: 'gemini',
      apiKey: 'AIzaExtensionTestKey123456',
      model: 'gemini-2.5-flash',
    });

    const locked = await lockExtensionByokVault();
    expect(locked.hasVault).toBe(true);
    expect(locked.unlocked).toBe(false);
    expect(await getUnlockedExtensionByok()).toBeNull();

    await expect(unlockExtensionByok('wrong-pass')).rejects.toThrow(/Incorrect vault passphrase/i);

    const unlockedAgain = await unlockExtensionByok('ext-passphrase');
    expect(unlockedAgain.unlocked).toBe(true);
  });

  it('supports device-bound WebCrypto vault with auto-unlock across session clears and web sync', async () => {
    const saved = await saveDeviceBoundExtensionByok({
      provider: 'openai',
      apiKey: 'sk-ext-device-123456',
      model: 'gpt-4o-mini',
    });
    expect(saved.unlocked).toBe(true);
    expect(saved.hasVault).toBe(true);
    expect(saved.mode).toBe('device');

    // Clear session memory (simulates MV3 service worker cold restart)
    await lockExtensionByokVault();
    const rehydrated = await getUnlockedExtensionByok();
    expect(rehydrated).toEqual({
      provider: 'openai',
      apiKey: 'sk-ext-device-123456',
      model: 'gpt-4o-mini',
    });

    // Sync from web (device mode) updates stored vault cleanly
    const synced = await syncExtensionByokFromWeb({
      mode: 'device',
      credentials: {
        provider: 'anthropic',
        apiKey: 'sk-ant-synced-999',
        model: 'claude-3-5-haiku-latest',
      },
    });
    expect(synced.unlocked).toBe(true);
    expect(synced.provider).toBe('anthropic');
    expect(synced.mode).toBe('device');
  });

  it('reports a rejected session write during key handoff', async () => {
    (globalThis as any).chrome = {
      storage: { session: { set: vi.fn().mockRejectedValue(new Error('Storage unavailable')) } },
    };
    await expect(
      syncExtensionByokFromWeb({
        mode: 'device',
        credentials: { provider: 'openai', apiKey: 'sk-ext-key-123456', model: 'gpt-4o-mini' },
      }),
    ).rejects.toThrow('Storage unavailable');
  });

  it('skips vault/IndexedDB lookup in getExtensionHeaders when x-byok-credentials header is already provided and bounds blocked IDB', async () => {
    vi.useFakeTimers();
    const idbOpen = vi.fn(() => {
      const req: Record<string, any> = {};
      queueMicrotask(() => req.onblocked?.());
      return req;
    });
    (globalThis as any).indexedDB = { open: idbOpen };

    const headersPromise = getExtensionHeaders(
      { 'x-byok-credentials': 'pre-encoded-creds' },
      { accessTokenOverride: 'jwt-123' },
    );
    const headers = await headersPromise;
    expect(headers['x-byok-credentials']).toBe('pre-encoded-creds');
    expect(idbOpen).not.toHaveBeenCalled();

    const statusPromise = getExtensionByokStatus();
    await vi.advanceTimersByTimeAsync(4000);
    const status = await statusPromise;
    expect(status.hasVault).toBe(false);
    expect(status.unlocked).toBe(false);
  });
});
