import { EncryptionUtil } from './encryption';
import {
  buildEncryptedOAuthState,
  InMemoryOAuthNonceStore,
  OAuthNonceStore,
  parseEncryptedOAuthState,
} from './oauth-state.util';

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

  it('delegates nonce replay checks to an injected OAuthNonceStore and bounds in-memory store', () => {
    const customStore: OAuthNonceStore = {
      consume: jest.fn().mockReturnValueOnce(true).mockReturnValueOnce(false),
    };
    const token = buildEncryptedOAuthState({ userId: 'user-custom' }, key);

    expect(parseEncryptedOAuthState(token, key, customStore)).toEqual({
      userId: 'user-custom',
      returnUrl: undefined,
      purpose: 'google_drive',
    });
    expect(parseEncryptedOAuthState(token, key, customStore)).toBeNull();
    expect(customStore.consume).toHaveBeenCalledTimes(2);

    const boundedStore = new InMemoryOAuthNonceStore(2);
    const future = Date.now() + 60_000;
    expect(boundedStore.consume('n1', future)).toBe(true);
    expect(boundedStore.consume('n2', future)).toBe(true);
    expect(boundedStore.consume('n3', future)).toBe(true);
    // Earliest entry evicted when maxEntries reached, preventing unbounded memory growth
    expect(boundedStore.size).toBe(2);
  });
});
