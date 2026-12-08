import * as crypto from 'node:crypto';

/**
 * AES-256-GCM symmetric encryption for protecting OAuth refresh tokens and credentials at rest.
 * Uses a 32-byte key derived via scrypt KDF with a random 12-byte IV and 16-byte auth tag.
 *
 * OWASP A02: Cryptographic Failures mitigation.
 */
export class EncryptionUtil {
  private static readonly ALGORITHM = 'aes-256-gcm';
  private static readonly IV_LENGTH = 12; // 96 bits for GCM
  private static readonly AUTH_TAG_LENGTH = 16; // 128 bits
  private static readonly SCRYPT_SALT = 'next-opportunity-crypto-salt-v1';
  private static readonly KEY_CACHE_LIMIT = 32;
  private static readonly keyCache = new Map<string, Buffer>();

  /**
   * Derives a deterministic 32-byte key from the secret using scrypt (memoized to prevent event-loop blocking).
   */
  private static deriveKey(secret: string): Buffer {
    const cached = this.keyCache.get(secret);
    if (cached) {
      return cached;
    }
    const derived = crypto.scryptSync(secret, this.SCRYPT_SALT, 32);
    if (this.keyCache.size >= this.KEY_CACHE_LIMIT) {
      const oldestKey = this.keyCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.keyCache.delete(oldestKey);
      }
    }
    this.keyCache.set(secret, derived);
    return derived;
  }

  /**
   * Encrypts plaintext string into a combined hex string: [IV (12B)] + [AuthTag (16B)] + [Ciphertext].
   */
  static encrypt(plaintext: string, secret: string): string {
    const key = this.deriveKey(secret);
    const iv = crypto.randomBytes(this.IV_LENGTH);
    const cipher = crypto.createCipheriv(this.ALGORITHM, key, iv, {
      authTagLength: this.AUTH_TAG_LENGTH,
    });

    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    // Combined payload: [IV (12B)] + [AuthTag (16B)] + [Ciphertext]
    return Buffer.concat([iv, authTag, encrypted]).toString('hex');
  }

  /**
   * Decrypts combined hex string using the secret. Throws on invalid secret or tampered data.
   */
  static decrypt(encryptedHex: string, secret: string): string {
    const buffer = Buffer.from(encryptedHex, 'hex');

    if (buffer.length < this.IV_LENGTH + this.AUTH_TAG_LENGTH) {
      throw new Error('Encrypted payload is corrupted or too short');
    }

    const iv = buffer.subarray(0, this.IV_LENGTH);
    const authTag = buffer.subarray(this.IV_LENGTH, this.IV_LENGTH + this.AUTH_TAG_LENGTH);
    const ciphertext = buffer.subarray(this.IV_LENGTH + this.AUTH_TAG_LENGTH);

    const key = this.deriveKey(secret);
    const decipher = crypto.createDecipheriv(this.ALGORITHM, key, iv, {
      authTagLength: this.AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  /**
   * Computes a SHA-256 hash (hex) for fast, opaque token lookups without storing plaintext tokens.
   */
  static hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Constant-time string comparison using fixed-length SHA-256 digests.
   */
  static timingSafeEqual(a: string, b: string): boolean {
    const hashA = crypto.createHash('sha256').update(a).digest();
    const hashB = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(hashA, hashB);
  }

  /**
   * Generates a cryptographically secure random token (e.g. for refresh tokens or OAuth state).
   */
  static generateSecureToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex');
  }
}
