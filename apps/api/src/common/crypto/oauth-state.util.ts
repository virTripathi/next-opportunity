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
const usedNonces = new Map<string, number>();

function consumeNonce(nonce: string, expiresAt: number): boolean {
  const now = Date.now();
  for (const [key, exp] of usedNonces.entries()) {
    if (exp <= now) {
      usedNonces.delete(key);
    }
  }
  if (usedNonces.has(nonce)) {
    return false;
  }
  usedNonces.set(nonce, expiresAt);
  return true;
}

/**
 * Generates an AES-256-GCM encrypted, HMAC-SHA256 authenticated OAuth state token.
 */
export function buildEncryptedOAuthState(
  payload: OAuthStatePayload,
  encryptionKey: string,
): string {
  const nonce = crypto.randomBytes(16).toString('hex');
  const expiresAt = Date.now() + OAUTH_STATE_TTL_MS;
  const purpose = payload.purpose ?? 'google_drive';
  const macInput = `${payload.userId ?? ''}:${purpose}:${nonce}:${expiresAt}:${payload.returnUrl ?? ''}`;
  const sig = crypto.createHmac('sha256', encryptionKey).update(macInput).digest('hex');

  const envelope: EncryptedOAuthState = {
    userId: payload.userId,
    returnUrl: payload.returnUrl,
    purpose,
    nonce,
    expiresAt,
    sig,
  };

  return EncryptionUtil.encrypt(JSON.stringify(envelope), encryptionKey);
}

/**
 * Decrypts and verifies an OAuth state token (mandatory signature, TTL, and single-use nonce replay check).
 */
export function parseEncryptedOAuthState(
  state: string,
  encryptionKey: string,
): OAuthStatePayload | null {
  try {
    const decrypted = EncryptionUtil.decrypt(state, encryptionKey);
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

    const expected = crypto.createHmac('sha256', encryptionKey).update(macInput).digest('hex');
    const sigBuf = Buffer.from(data.sig, 'hex');
    const expectedBuf = Buffer.from(expected, 'hex');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    if (!consumeNonce(data.nonce, data.expiresAt)) {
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
