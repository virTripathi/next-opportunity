import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BYOK_ERROR_CODE,
  BYOK_HEADER_NAME,
  decodeByokHeader,
  decryptByokVault,
  encryptByokVault,
} from '@runglane/shared-types';
import { byokVaultStore } from '../crypto/byok-vault.store';
import { api } from '../api/client';

describe('BYOK WebCrypto Vault & ApiClient integration', () => {
  beforeEach(async () => {
    byokVaultStore.setActiveUserId('test-user-1');
    await byokVaultStore.removeVault();
    api.setToken('jwt-access-token');
    api.setOnByokRequired(null);
    vi.restoreAllMocks();
  });

  it('encrypts and decrypts credentials with PBKDF2 + AES-GCM and rejects wrong passphrases', async () => {
    const encrypted = await encryptByokVault(
      {
        provider: 'anthropic',
        apiKey: 'sk-ant-secret-key-123456',
        model: 'claude-3-5-haiku-latest',
      },
      'strong-passphrase',
      100_000,
    );

    expect(encrypted.ciphertext).not.toContain('sk-ant-secret-key');
    expect(encrypted.algorithm).toBe('AES-GCM');
    expect(encrypted.kdf).toBe('PBKDF2-SHA256');

    const decrypted = await decryptByokVault(encrypted, 'strong-passphrase');
    expect(decrypted).toEqual({
      provider: 'anthropic',
      apiKey: 'sk-ant-secret-key-123456',
      model: 'claude-3-5-haiku-latest',
    });

    await expect(decryptByokVault(encrypted, 'wrong-passphrase')).rejects.toThrow(
      /Incorrect vault passphrase/i,
    );
  });

  it('keeps decrypted credentials strictly in memory, clears on lock, and sends header on AI calls', async () => {
    await byokVaultStore.saveAndUnlock(
      { provider: 'openai', apiKey: 'sk-openai-test-key-123456', model: 'gpt-4o-mini' },
      'my-passphrase',
    );
    expect(byokVaultStore.isUnlocked()).toBe(true);

    let capturedHeader = '';
    globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      capturedHeader = (init.headers as Record<string, string>)[BYOK_HEADER_NAME] || '';
      return new Response(
        JSON.stringify({
          success: true,
          statusCode: 200,
          traceId: 't1',
          timestamp: new Date().toISOString(),
          data: { pitchMarkdown: 'Tailored pitch', keyStrengths: ['TS'] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    await api.tailorPitch('job-1');
    expect(capturedHeader).toBeTruthy();
    expect(decodeByokHeader(capturedHeader)).toEqual({
      provider: 'openai',
      apiKey: 'sk-openai-test-key-123456',
      model: 'gpt-4o-mini',
    });

    byokVaultStore.lockVault();
    expect(byokVaultStore.isUnlocked()).toBe(false);
    expect(byokVaultStore.getUnlockedCredentials()).toBeNull();
  });

  it('prompts for BYOK unlock on 428 BYOK_KEY_REQUIRED and retries once unlocked', async () => {
    await byokVaultStore.saveAndUnlock(
      { provider: 'gemini', apiKey: 'AIzaTestByokKey123456789012345' },
      'unlock-pass',
    );
    byokVaultStore.lockVault();

    let attempt = 0;
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      attempt++;
      if (attempt === 1) {
        return new Response(
          JSON.stringify({
            success: false,
            statusCode: 428,
            traceId: 't1',
            timestamp: new Date().toISOString(),
            data: null,
            error: BYOK_ERROR_CODE.KEY_REQUIRED,
            message: 'Your browser API key is locked or not configured.',
          }),
          { status: 428, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          statusCode: 200,
          traceId: 't2',
          timestamp: new Date().toISOString(),
          data: { pitchMarkdown: 'Unlocked pitch', keyStrengths: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    api.setOnByokRequired(async () => {
      await byokVaultStore.unlock('unlock-pass');
      return true;
    });

    const result = await api.tailorPitch('job-1');
    expect(result.pitchMarkdown).toBe('Unlocked pitch');
    expect(attempt).toBe(2);
  });

  it('supports zero-passphrase device-bound WebCrypto storage with auto-unlock across session reloads', async () => {
    await byokVaultStore.saveDeviceBoundAndUnlock({
      provider: 'gemini',
      apiKey: 'AIzaDeviceBoundKey123456',
      model: 'gemini-2.5-flash',
    });

    expect(byokVaultStore.isUnlocked()).toBe(true);
    const meta = await byokVaultStore.getVaultMeta();
    expect(meta?.mode).toBe('device');
    expect(meta?.providerHint).toBe('gemini');

    // Simulate reload / memory lock and auto-hydrate without passphrase
    byokVaultStore.lockVault();
    expect(byokVaultStore.isUnlocked()).toBe(false);

    const hydrated = await byokVaultStore.hydrateAutoUnlock();
    expect(hydrated).toBe(true);
    expect(byokVaultStore.isUnlocked()).toBe(true);
    expect(byokVaultStore.getUnlockedCredentials()).toEqual({
      provider: 'gemini',
      apiKey: 'AIzaDeviceBoundKey123456',
      model: 'gemini-2.5-flash',
    });

    const exported = await byokVaultStore.exportForExtension();
    expect(exported).toEqual({
      mode: 'device',
      credentials: {
        provider: 'gemini',
        apiKey: 'AIzaDeviceBoundKey123456',
        model: 'gemini-2.5-flash',
      },
    });
  });
});
