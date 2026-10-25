import { EncryptionUtil } from './encryption';

describe('EncryptionUtil', () => {
  const secret = 'super-secret-test-master-key-12345';

  it('should encrypt and decrypt a plaintext string correctly', () => {
    const original = JSON.stringify({
      accessToken: 'ya29.a0AfH6SM...',
      refreshToken: '1//0gX9...',
      scope: 'https://www.googleapis.com/auth/drive.file',
    });

    const encrypted = EncryptionUtil.encrypt(original, secret);
    expect(typeof encrypted).toBe('string');
    expect(encrypted).not.toContain('ya29');

    const decrypted = EncryptionUtil.decrypt(encrypted, secret);
    expect(decrypted).toBe(original);
    expect(JSON.parse(decrypted)).toEqual(JSON.parse(original));
  });

  it('should generate different ciphertexts for the same plaintext due to random IVs', () => {
    const text = 'my-token';
    const enc1 = EncryptionUtil.encrypt(text, secret);
    const enc2 = EncryptionUtil.encrypt(text, secret);

    expect(enc1).not.toBe(enc2);
    expect(EncryptionUtil.decrypt(enc1, secret)).toBe(text);
    expect(EncryptionUtil.decrypt(enc2, secret)).toBe(text);
  });

  it('should fail decryption if secret is incorrect', () => {
    const encrypted = EncryptionUtil.encrypt('sensitive-data', secret);
    expect(() => EncryptionUtil.decrypt(encrypted, 'wrong-secret')).toThrow();
  });

  it('should fail decryption if ciphertext is tampered with', () => {
    const encrypted = EncryptionUtil.encrypt('sensitive-data', secret);
    // Flip a character in the hex string
    const tampered =
      encrypted.slice(0, 10) + (encrypted[10] === 'a' ? 'b' : 'a') + encrypted.slice(11);
    expect(() => EncryptionUtil.decrypt(tampered, secret)).toThrow();
  });
});
