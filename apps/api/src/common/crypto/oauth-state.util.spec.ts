import { EncryptionUtil } from './encryption';
import { buildEncryptedOAuthState, parseEncryptedOAuthState } from './oauth-state.util';

describe('oauth-state.util', () => {
  const key = 'test-encryption-key-min-32-chars-security!';

  it('builds and parses a valid encrypted OAuth state once (single-use nonce)', () => {
    const token = buildEncryptedOAuthState(
      { userId: 'user-1', returnUrl: 'http://localhost:5173', purpose: 'google_drive' },
      key,
    );

    const parsed = parseEncryptedOAuthState(token, key);
    expect(parsed).toEqual({
      userId: 'user-1',
      returnUrl: 'http://localhost:5173',
      purpose: 'google_drive',
    });

    // Replay of the same state token must be rejected
    expect(parseEncryptedOAuthState(token, key)).toBeNull();
  });

  it('rejects expired OAuth state or missing mandatory expiresAt/sig/nonce fields', () => {
    const forgedMissingFields = EncryptionUtil.encrypt(
      JSON.stringify({ userId: 'user-1', returnUrl: 'http://localhost:5173' }),
      key,
    );
    expect(parseEncryptedOAuthState(forgedMissingFields, key)).toBeNull();

    const expired = EncryptionUtil.encrypt(
      JSON.stringify({
        userId: 'user-1',
        purpose: 'google_drive',
        nonce: 'abc',
        expiresAt: Date.now() - 1000,
        sig: 'deadbeef',
      }),
      key,
    );
    expect(parseEncryptedOAuthState(expired, key)).toBeNull();
  });

  it('rejects tampered state ciphertext or wrong encryption key', () => {
    const token = buildEncryptedOAuthState({ userId: 'user-1' }, key);
    expect(parseEncryptedOAuthState(token, 'wrong-key-different-32-chars-minimum!')).toBeNull();
    expect(parseEncryptedOAuthState(token.slice(0, -4) + 'ffff', key)).toBeNull();
  });
});
