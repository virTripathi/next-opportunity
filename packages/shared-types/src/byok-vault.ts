import {
  ByokCredentials,
  ByokCredentialsSchema,
  DeviceByokCipherRecord,
  DeviceByokCipherRecordSchema,
  EncryptedByokVault,
  EncryptedByokVaultSchema,
} from './byok';

export const DEFAULT_BYOK_KDF_ITERATIONS = 600_000;

interface SubtleCryptoLike {
  generateKey(
    algorithm: { name: string; length: number },
    extractable: boolean,
    keyUsages: string[],
  ): Promise<unknown>;
  importKey(
    format: 'raw',
    keyData: Uint8Array,
    algorithm: { name: string },
    extractable: boolean,
    keyUsages: string[],
  ): Promise<unknown>;
  deriveKey(
    algorithm: {
      name: string;
      salt: Uint8Array;
      iterations: number;
      hash: string;
    },
    baseKey: unknown,
    derivedKeyType: { name: string; length: number },
    extractable: boolean,
    keyUsages: string[],
  ): Promise<unknown>;
  encrypt(
    algorithm: { name: string; iv: Uint8Array },
    key: unknown,
    data: Uint8Array,
  ): Promise<ArrayBuffer>;
  decrypt(
    algorithm: { name: string; iv: Uint8Array },
    key: unknown,
    data: Uint8Array,
  ): Promise<ArrayBuffer>;
}

interface CryptoLike {
  subtle?: SubtleCryptoLike;
  getRandomValues(array: Uint8Array): Uint8Array;
}

function getCrypto(): CryptoLike {
  const cryptoObj = (globalThis as unknown as { crypto?: CryptoLike }).crypto;
  if (!cryptoObj || !cryptoObj.subtle || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('WebCrypto API (crypto.subtle) is unavailable in this environment');
  }
  return cryptoObj;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usages: ('encrypt' | 'decrypt')[],
): Promise<unknown> {
  const subtle = getCrypto().subtle!;
  const passphraseBytes = new TextEncoder().encode(passphrase);
  const baseKey = await subtle.importKey('raw', passphraseBytes, { name: 'PBKDF2' }, false, [
    'deriveKey',
  ]);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

/**
 * Encrypts BYOK credentials client-side using PBKDF2-SHA256 + AES-256-GCM.
 */
export async function encryptByokVault(
  credentials: ByokCredentials,
  passphrase: string,
  iterations = DEFAULT_BYOK_KDF_ITERATIONS,
): Promise<EncryptedByokVault> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Vault passphrase must be at least 4 characters');
  }
  const validated = ByokCredentialsSchema.parse(credentials);
  const cryptoObj = getCrypto();
  const salt = cryptoObj.getRandomValues(new Uint8Array(16));
  const iv = cryptoObj.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(validated));
  const encryptedBuffer = await cryptoObj.subtle!.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  return {
    version: 1,
    algorithm: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    providerHint: validated.provider,
    modelHint: validated.model,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Decrypts a persisted BYOK vault strictly into memory using the user passphrase.
 */
export async function decryptByokVault(
  vaultInput: EncryptedByokVault,
  passphrase: string,
): Promise<ByokCredentials> {
  if (!passphrase) {
    throw new Error('Vault passphrase is required');
  }
  const vault = EncryptedByokVaultSchema.parse(vaultInput);
  const salt = base64ToBytes(vault.salt);
  const iv = base64ToBytes(vault.iv);
  const ciphertext = base64ToBytes(vault.ciphertext);
  const key = await deriveAesKey(passphrase, salt, vault.iterations, ['decrypt']);

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await getCrypto().subtle!.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new Error('Incorrect vault passphrase or corrupted key vault');
  }

  const decoded = new TextDecoder().decode(new Uint8Array(decryptedBuffer));
  return ByokCredentialsSchema.parse(JSON.parse(decoded));
}

/**
 * Generates a non-extractable AES-256-GCM CryptoKey for device-bound browser vaults.
 */
export async function generateDeviceAesKey(): Promise<unknown> {
  return getCrypto().subtle!.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/**
 * Encrypts BYOK credentials using a device-bound non-extractable WebCrypto CryptoKey.
 */
export async function encryptByokWithDeviceKey(
  credentials: ByokCredentials,
  deviceKey: unknown,
): Promise<DeviceByokCipherRecord> {
  const validated = ByokCredentialsSchema.parse(credentials);
  const cryptoObj = getCrypto();
  const iv = cryptoObj.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(validated));
  const encryptedBuffer = await cryptoObj.subtle!.encrypt(
    { name: 'AES-GCM', iv },
    deviceKey,
    plaintext,
  );

  return {
    version: 2,
    mode: 'device',
    algorithm: 'AES-GCM',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    providerHint: validated.provider,
    modelHint: validated.model,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Decrypts a device-bound BYOK vault record strictly into memory using its CryptoKey handle.
 */
export async function decryptByokWithDeviceKey(
  recordInput: DeviceByokCipherRecord,
  deviceKey: unknown,
): Promise<ByokCredentials> {
  const record = DeviceByokCipherRecordSchema.parse(recordInput);
  const iv = base64ToBytes(record.iv);
  const ciphertext = base64ToBytes(record.ciphertext);

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await getCrypto().subtle!.decrypt(
      { name: 'AES-GCM', iv },
      deviceKey,
      ciphertext,
    );
  } catch {
    throw new Error('Failed to decrypt device-bound API key vault');
  }

  const decoded = new TextDecoder().decode(new Uint8Array(decryptedBuffer));
  return ByokCredentialsSchema.parse(JSON.parse(decoded));
}

/**
 * Encodes unlocked BYOK credentials into an ASCII-safe header value for HTTPS transport.
 */
export function encodeByokHeader(credentials: ByokCredentials): string {
  const validated = ByokCredentialsSchema.parse(credentials);
  const bytes = new TextEncoder().encode(JSON.stringify(validated));
  return bytesToBase64(bytes);
}

/**
 * Decodes and validates an incoming x-byok-credentials header (supports base64 or raw JSON).
 */
export function decodeByokHeader(rawHeader: string): ByokCredentials {
  const trimmed = rawHeader.trim();
  if (!trimmed) {
    throw new Error('Empty BYOK credentials header');
  }
  const jsonText = trimmed.startsWith('{')
    ? trimmed
    : new TextDecoder().decode(base64ToBytes(trimmed));
  return ByokCredentialsSchema.parse(JSON.parse(jsonText));
}
