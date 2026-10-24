import * as crypto from 'node:crypto';

/**
 * AES-256-GCM symmetric encryption for protecting OAuth refresh tokens and credentials at rest.
 * Uses a 32-byte key (derived via SHA-256 from secret) with random 12-byte IV and 16-byte auth tag.
 */
export class EncryptionUtil {
  private static readonly ALGORITHM = 'aes-256-gcm';
  private static readonly IV_LENGTH = 12; // 96 bits for GCM
  private static readonly AUTH_TAG_LENGTH = 16; // 128 bits

  /**
   * Derives a deterministic 32-byte key from the provided secret string.
   */
  private static deriveKey(secret: string): Buffer {
    return crypto.createHash('sha256').update(secret).digest();
  }

  /**
   * Encrypts plaintext string into a combined hex string containing: iv + authTag + ciphertext.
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
   * Decrypts combined hex string using the secret. Throws if data has been tampered with.
   */
  static decrypt(encryptedHex: string, secret: string): string {
    const key = this.deriveKey(secret);
    const buffer = Buffer.from(encryptedHex, 'hex');

    if (buffer.length < this.IV_LENGTH + this.AUTH_TAG_LENGTH) {
      throw new Error('Encrypted payload is corrupted or too short');
    }

    const iv = buffer.subarray(0, this.IV_LENGTH);
    const authTag = buffer.subarray(this.IV_LENGTH, this.IV_LENGTH + this.AUTH_TAG_LENGTH);
    const ciphertext = buffer.subarray(this.IV_LENGTH + this.AUTH_TAG_LENGTH);

    const decipher = crypto.createDecipheriv(this.ALGORITHM, key, iv, {
      authTagLength: this.AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  }
}
