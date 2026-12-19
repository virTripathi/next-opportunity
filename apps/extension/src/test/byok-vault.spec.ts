import { describe, it, expect, beforeEach } from 'vitest';
import { BYOK_HEADER_NAME, decodeByokHeader } from '@nextop/shared-types';
import {
  deleteExtensionByokVault,
  getExtensionByokStatus,
  getUnlockedExtensionByok,
  lockExtensionByokVault,
  saveAndUnlockExtensionByok,
  unlockExtensionByok,
} from '../background/byok-vault.service';
import { getExtensionHeaders } from '../background/auth-session.service';

describe('Extension BYOK encrypted vault', () => {
  beforeEach(async () => {
    await deleteExtensionByokVault();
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
});
