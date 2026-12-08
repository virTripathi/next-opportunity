import * as crypto from 'node:crypto';
import { EncryptionUtil } from './encryption';

export type GoogleOAuthPurpose = 'google_drive' | 'google_gmail';

export interface OAuthStatePayload {
  userId?: string;
  returnUrl?: string;
  purpose?: GoogleOAuthPurpose;
}

interface EncryptedOAuthState extends OAuthStatePayload {
  nonce: string;
  expiresAt: number;
  sig: string;
}

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const OAUTH_NONCE_STORE = 'OAUTH_NONCE_STORE';

export interface OAuthNonceStore {
  consume(nonce: string, expiresAt: number): boolean;
}

/**
 * Bounded in-memory nonce replay store suitable for single-instance runtimes.
 * Swap via OAUTH_NONCE_STORE DI token for Redis/database multi-instance storage.
 */
export class InMemoryOAuthNonceStore implements OAuthNonceStore {
  private readonly usedNonces = new Map<string, number>();

  constructor(private readonly maxEntries = 10_000) {}

  get size(): number {
    return this.usedNonces.size;
  }

  consume(nonce: string, expiresAt: number): boolean {
    const now = Date.now();
    for (const [key, exp] of this.usedNonces.entries()) {
      if (exp <= now) {
        this.usedNonces.delete(key);
      }
    }
    if (this.usedNonces.has(nonce)) {
      return false;
    }
    while (this.usedNonces.size >= this.maxEntries) {
      const oldestKey = this.usedNonces.keys().next().value;
      if (oldestKey === undefined) break;
      this.usedNonces.delete(oldestKey);
    }
    this.usedNonces.set(nonce, expiresAt);
    return true;
  }
}

const defaultNonceStore = new InMemoryOAuthNonceStore();
const OAUTH_HKDF_SALT = Buffer.from('next-opportunity-oauth-state-v1', 'utf8');

function deriveOAuthSubkey(
  masterSecret: string,
  domainInfo: 'aes-256-gcm' | 'hmac-sha256',
): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(masterSecret, 'utf8'),
      OAUTH_HKDF_SALT,
      Buffer.from(domainInfo, 'utf8'),
      32,
    ),
  );
}

/**
 * Generates an AES-256-GCM encrypted, HMAC-SHA256 authenticated OAuth state token.
 */
export function buildEncryptedOAuthState(
  payload: OAuthStatePayload,
  encryptionKey: string,
): string {
  const hmacKey = deriveOAuthSubkey(encryptionKey, 'hmac-sha256');
  const aesSecret = deriveOAuthSubkey(encryptionKey, 'aes-256-gcm').toString('hex');
  const nonce = crypto.randomBytes(16).toString('hex');
  const expiresAt = Date.now() + OAUTH_STATE_TTL_MS;
  const purpose = payload.purpose ?? 'google_drive';
  const macInput = `${payload.userId ?? ''}:${purpose}:${nonce}:${expiresAt}:${payload.returnUrl ?? ''}`;
  const sig = crypto.createHmac('sha256', hmacKey).update(macInput).digest('hex');

  const envelope: EncryptedOAuthState = {
    userId: payload.userId,
    returnUrl: payload.returnUrl,
    purpose,
    nonce,
    expiresAt,
    sig,
  };

  return EncryptionUtil.encrypt(JSON.stringify(envelope), aesSecret);
}

/**
 * Decrypts and verifies an OAuth state token (mandatory signature, TTL, and single-use nonce replay check).
 */
export function parseEncryptedOAuthState(
  state: string,
  encryptionKey: string,
  nonceStore: OAuthNonceStore = defaultNonceStore,
): OAuthStatePayload | null {
  try {
    const hmacKey = deriveOAuthSubkey(encryptionKey, 'hmac-sha256');
    const aesSecret = deriveOAuthSubkey(encryptionKey, 'aes-256-gcm').toString('hex');
    const decrypted = EncryptionUtil.decrypt(state, aesSecret);
    const data = JSON.parse(decrypted) as Partial<EncryptedOAuthState>;

    if (
      typeof data.expiresAt !== 'number' ||
      !Number.isFinite(data.expiresAt) ||
      Date.now() > data.expiresAt ||
      typeof data.nonce !== 'string' ||
      data.nonce.length === 0 ||
      typeof data.sig !== 'string' ||
      data.sig.length === 0
    ) {
      return null;
    }

    const macInput = data.purpose
      ? `${data.userId ?? ''}:${data.purpose}:${data.nonce}:${data.expiresAt}:${data.returnUrl ?? ''}`
      : `${data.userId ?? ''}:${data.nonce}:${data.expiresAt}:${data.returnUrl ?? ''}`;

    const expected = crypto.createHmac('sha256', hmacKey).update(macInput).digest('hex');
    const sigBuf = Buffer.from(data.sig, 'hex');
    const expectedBuf = Buffer.from(expected, 'hex');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    if (!nonceStore.consume(data.nonce, data.expiresAt)) {
      return null;
    }

    return {
      userId: data.userId,
      returnUrl: data.returnUrl,
      purpose: data.purpose,
    };
  } catch {
    return null;
  }
}
