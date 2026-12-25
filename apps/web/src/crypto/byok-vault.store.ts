import {
  decryptByokVault,
  decryptByokWithDeviceKey,
  DeviceByokCipherRecordSchema,
  encryptByokVault,
  encryptByokWithDeviceKey,
  EncryptedByokVaultSchema,
  generateDeviceAesKey,
  type ByokCredentials,
  type ByokVaultMode,
  type DeviceByokCipherRecord,
  type EncryptedByokVault,
  type ExtensionByokSyncPayload,
} from '@runglane/shared-types';

const DB_NAME = 'runglane_byok_vault_db';
const DB_VERSION = 1;
const STORE_NAME = 'vaults';

export interface DeviceBoundVaultEntry {
  version: 2;
  mode: 'device';
  algorithm: 'AES-GCM';
  iv: string;
  ciphertext: string;
  cryptoKey: unknown;
  providerHint?: DeviceByokCipherRecord['providerHint'];
  modelHint?: string;
  updatedAt: string;
}

export type StoredVaultRecord = EncryptedByokVault | DeviceBoundVaultEntry;

export interface ByokVaultMeta {
  mode: ByokVaultMode;
  providerHint?: EncryptedByokVault['providerHint'];
  modelHint?: string;
  updatedAt: string;
}

type VaultListener = () => void;

function isDeviceVaultEntry(raw: unknown): raw is DeviceBoundVaultEntry {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Record<string, unknown>;
  if (candidate.mode !== 'device' || candidate.version !== 2 || !candidate.cryptoKey) {
    return false;
  }
  return DeviceByokCipherRecordSchema.safeParse(candidate).success;
}

class WebByokVaultStore {
  private activeUserId: string | null = null;
  private unlockedCredentials: ByokCredentials | null = null;
  private readonly memoryFallback = new Map<string, StoredVaultRecord>();
  private readonly listeners = new Set<VaultListener>();

  private getStorageKey(userId?: string | null): string {
    return (userId ?? this.activeUserId ?? 'default').trim() || 'default';
  }

  private notify(): void {
    this.listeners.forEach((cb) => cb());
  }

  subscribe(listener: VaultListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setActiveUserId(userId: string | null): void {
    const normalized = userId?.trim() || null;
    if (this.activeUserId !== normalized) {
      this.activeUserId = normalized;
      this.unlockedCredentials = null;
      this.notify();
    }
  }

  getUnlockedCredentials(): ByokCredentials | null {
    return this.unlockedCredentials;
  }

  isUnlocked(): boolean {
    return this.unlockedCredentials !== null;
  }

  lockVault(): void {
    if (this.unlockedCredentials !== null) {
      this.unlockedCredentials = null;
      this.notify();
    }
  }

  private openDatabase(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error('Failed to open key vault storage'));
    });
  }

  private async readVault(userId?: string | null): Promise<StoredVaultRecord | null> {
    const key = this.getStorageKey(userId);
    const db = await this.openDatabase();
    if (!db) {
      return this.memoryFallback.get(key) ?? null;
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        db.close();
        if (!req.result) {
          resolve(null);
          return;
        }
        if (isDeviceVaultEntry(req.result)) {
          resolve(req.result);
          return;
        }
        const parsed = EncryptedByokVaultSchema.safeParse(req.result);
        resolve(parsed.success ? parsed.data : null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to read encrypted key vault'));
      };
    });
  }

  private async writeVault(vault: StoredVaultRecord, userId?: string | null): Promise<void> {
    const key = this.getStorageKey(userId);
    const db = await this.openDatabase();
    if (!db) {
      this.memoryFallback.set(key, vault);
      return;
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(vault, key);
      req.onsuccess = () => {
        db.close();
        resolve();
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to save encrypted key vault'));
      };
    });
  }

  private async clearStoredVault(userId?: string | null): Promise<void> {
    const key = this.getStorageKey(userId);
    const db = await this.openDatabase();
    if (!db) {
      this.memoryFallback.delete(key);
      return;
    }

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(key);
      req.onsuccess = () => {
        db.close();
        resolve();
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to remove encrypted key vault'));
      };
    });
  }

  async hasSavedVault(userId?: string | null): Promise<boolean> {
    const vault = await this.readVault(userId);
    return vault !== null;
  }

  async getVaultMeta(userId?: string | null): Promise<ByokVaultMeta | null> {
    const vault = await this.readVault(userId);
    if (!vault) return null;
    if (isDeviceVaultEntry(vault)) {
      return {
        mode: 'device',
        providerHint: vault.providerHint,
        modelHint: vault.modelHint,
        updatedAt: vault.updatedAt,
      };
    }
    return {
      mode: 'passphrase',
      providerHint: vault.providerHint,
      modelHint: vault.modelHint,
      updatedAt: vault.updatedAt,
    };
  }

  /**
   * Encrypts credentials using a browser-bound non-extractable WebCrypto CryptoKey (zero passphrase).
   */
  async saveDeviceBoundAndUnlock(
    credentials: ByokCredentials,
    userId?: string | null,
  ): Promise<void> {
    const normalized: ByokCredentials = {
      ...credentials,
      model: credentials.model?.trim() || undefined,
      baseUrl: credentials.baseUrl?.trim() || undefined,
    };
    const deviceKey = await generateDeviceAesKey();
    const cipherRecord = await encryptByokWithDeviceKey(normalized, deviceKey);
    const entry: DeviceBoundVaultEntry = {
      ...cipherRecord,
      cryptoKey: deviceKey,
    };
    await this.writeVault(entry, userId);
    this.unlockedCredentials = normalized;
    this.notify();
  }

  /**
   * Auto-unlocks device-bound vaults on session restore/page refresh without prompting for a passphrase.
   */
  async hydrateAutoUnlock(userId?: string | null): Promise<boolean> {
    if (this.unlockedCredentials) {
      return true;
    }
    const vault = await this.readVault(userId);
    if (!vault || !isDeviceVaultEntry(vault)) {
      return false;
    }
    try {
      this.unlockedCredentials = await decryptByokWithDeviceKey(vault, vault.cryptoKey);
      this.notify();
      return true;
    } catch {
      return false;
    }
  }

  async saveAndUnlock(
    credentials: ByokCredentials,
    passphrase: string,
    userId?: string | null,
  ): Promise<void> {
    const normalized: ByokCredentials = {
      ...credentials,
      model: credentials.model?.trim() || undefined,
      baseUrl: credentials.baseUrl?.trim() || undefined,
    };
    const encrypted = await encryptByokVault(normalized, passphrase);
    await this.writeVault(encrypted, userId);
    this.unlockedCredentials = normalized;
    this.notify();
  }

  async unlock(passphrase: string, userId?: string | null): Promise<ByokCredentials> {
    const vault = await this.readVault(userId);
    if (!vault) {
      throw new Error('No encrypted API key found in this browser.');
    }
    if (isDeviceVaultEntry(vault)) {
      const decrypted = await decryptByokWithDeviceKey(vault, vault.cryptoKey);
      this.unlockedCredentials = decrypted;
      this.notify();
      return decrypted;
    }
    const decrypted = await decryptByokVault(vault, passphrase);
    this.unlockedCredentials = decrypted;
    this.notify();
    return decrypted;
  }

  async exportForExtension(userId?: string | null): Promise<ExtensionByokSyncPayload | null> {
    const vault = await this.readVault(userId);
    if (!vault) return null;
    if (isDeviceVaultEntry(vault)) {
      const creds =
        this.unlockedCredentials ?? (await decryptByokWithDeviceKey(vault, vault.cryptoKey));
      return { mode: 'device', credentials: creds };
    }
    return { mode: 'passphrase', vault };
  }

  async removeVault(userId?: string | null): Promise<void> {
    await this.clearStoredVault(userId);
    this.unlockedCredentials = null;
    this.notify();
  }
}

export const byokVaultStore = new WebByokVaultStore();
