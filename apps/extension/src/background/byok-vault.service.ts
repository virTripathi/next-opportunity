import {
  ByokCredentialsSchema,
  decryptByokVault,
  decryptByokWithDeviceKey,
  DeviceByokCipherRecordSchema,
  encryptByokVault,
  encryptByokWithDeviceKey,
  EncryptedByokVaultSchema,
  generateDeviceAesKey,
  type ByokCredentials,
  type DeviceByokCipherRecord,
  type EncryptedByokVault,
  type ExtensionByokStatusSummary,
  type ExtensionByokSyncPayload,
} from '@nextop/shared-types';
import { storageGet, storageRemove, storageSet } from './tab-state.store';

const VAULT_LOCAL_KEY_PREFIX = 'byokVault_';
const SESSION_UNLOCKED_KEY = 'byokUnlockedSession';
const IDB_NAME = 'nextop_ext_byok_vault_db';
const IDB_VERSION = 1;
const IDB_STORE = 'vaults';
const IDB_TIMEOUT_MS = 3000;

export type ExtensionByokStatus = ExtensionByokStatusSummary;

interface DeviceBoundExtensionVault {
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

const memoryLocal = new Map<string, unknown>();
const memorySession = new Map<string, unknown>();
const memoryDeviceVaults = new Map<string, DeviceBoundExtensionVault>();

function isDeviceVault(raw: unknown): raw is DeviceBoundExtensionVault {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Record<string, unknown>;
  if (candidate.mode !== 'device' || candidate.version !== 2 || !candidate.cryptoKey) {
    return false;
  }
  return DeviceByokCipherRecordSchema.safeParse(candidate).success;
}

function openExtensionIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    const finish = (err?: Error, db?: IDBDatabase) => {
      if (settled) {
        if (db) db.close();
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (err) {
        reject(err);
      } else {
        resolve(db ?? null);
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      finish(new Error('Timed out opening extension key vault DB'));
    }, IDB_TIMEOUT_MS);

    try {
      const request = indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = () => {
        if (timedOut) {
          request.result.close();
          return;
        }
        finish(undefined, request.result);
      };
      request.onerror = () =>
        finish(request.error ?? new Error('Failed to open extension key vault DB'));
      request.onblocked = () => finish(new Error('Extension key vault DB open was blocked'));
    } catch (err) {
      finish(err instanceof Error ? err : new Error('Failed to open extension key vault DB'));
    }
  });
}

async function runIdbOperation<T>(
  mode: IDBTransactionMode,
  execute: (store: IDBObjectStore) => IDBRequest,
  mapResult: (raw: unknown) => T,
  fallback: () => T,
  errorMessage: string,
): Promise<T> {
  const db = await openExtensionIdb().catch(() => null);
  if (!db) {
    return fallback();
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error, value?: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        db.close();
      } catch {
        // Ignore close errors on aborted connection
      }
      if (err) {
        reject(err);
      } else {
        resolve(value as T);
      }
    };

    const timer = setTimeout(() => finish(new Error(errorMessage)), IDB_TIMEOUT_MS);

    try {
      const tx = db.transaction(IDB_STORE, mode);
      const store = tx.objectStore(IDB_STORE);
      const req = execute(store);
      req.onsuccess = () => finish(undefined, mapResult(req.result));
      req.onerror = () => finish(req.error ?? new Error(errorMessage));
      tx.onabort = () => finish(tx.error ?? new Error(errorMessage));
      tx.onerror = () => finish(tx.error ?? new Error(errorMessage));
    } catch (err) {
      finish(err instanceof Error ? err : new Error(errorMessage));
    }
  });
}

async function readDeviceVault(key: string): Promise<DeviceBoundExtensionVault | null> {
  return runIdbOperation(
    'readonly',
    (store) => store.get(key),
    (raw) => (isDeviceVault(raw) ? raw : null),
    () => memoryDeviceVaults.get(key) ?? null,
    'Failed to read device key vault',
  );
}

async function writeDeviceVault(key: string, entry: DeviceBoundExtensionVault): Promise<void> {
  return runIdbOperation(
    'readwrite',
    (store) => store.put(entry, key),
    () => undefined,
    () => {
      memoryDeviceVaults.set(key, entry);
    },
    'Failed to save device key vault',
  );
}

async function deleteDeviceVault(key: string): Promise<void> {
  return runIdbOperation(
    'readwrite',
    (store) => store.delete(key),
    () => undefined,
    () => {
      memoryDeviceVaults.delete(key);
    },
    'Failed to delete device key vault',
  );
}

function localGet(keys: string[]): Promise<Record<string, any>> {
  if (typeof chrome !== 'undefined' && typeof chrome.storage?.local?.get === 'function') {
    return storageGet(chrome.storage.local as chrome.storage.StorageArea, keys);
  }
  const out: Record<string, any> = {};
  for (const k of keys) {
    if (memoryLocal.has(k)) out[k] = memoryLocal.get(k);
  }
  return Promise.resolve(out);
}

function localSet(items: Record<string, any>): Promise<void> {
  if (typeof chrome !== 'undefined' && typeof chrome.storage?.local?.set === 'function') {
    return storageSet(chrome.storage.local as chrome.storage.StorageArea, items);
  }
  for (const [k, v] of Object.entries(items)) {
    memoryLocal.set(k, v);
  }
  return Promise.resolve();
}

function localRemove(keys: string[]): Promise<void> {
  if (typeof chrome !== 'undefined' && typeof chrome.storage?.local?.remove === 'function') {
    return storageRemove(chrome.storage.local as chrome.storage.StorageArea, keys);
  }
  for (const k of keys) {
    memoryLocal.delete(k);
  }
  return Promise.resolve();
}

function sessionGet(key: string): Promise<any> {
  if (typeof chrome !== 'undefined' && typeof chrome.storage?.session?.get === 'function') {
    return storageGet(chrome.storage.session as chrome.storage.StorageArea, [key]).then(
      (res) => res?.[key],
    );
  }
  return Promise.resolve(memorySession.get(key));
}

function sessionSet(key: string, val: any): Promise<void> {
  if (typeof chrome !== 'undefined' && typeof chrome.storage?.session?.set === 'function') {
    return storageSet(chrome.storage.session as chrome.storage.StorageArea, { [key]: val });
  }
  memorySession.set(key, val);
  return Promise.resolve();
}

function sessionRemove(key: string): Promise<void> {
  if (typeof chrome !== 'undefined' && typeof chrome.storage?.session?.remove === 'function') {
    return storageRemove(chrome.storage.session as chrome.storage.StorageArea, [key]);
  }
  memorySession.delete(key);
  return Promise.resolve();
}

async function getActiveUserId(): Promise<string> {
  const local = await localGet(['userId']);
  return typeof local.userId === 'string' && local.userId.trim() ? local.userId.trim() : 'default';
}

async function getActiveUserVaultKey(): Promise<string> {
  const uid = await getActiveUserId();
  return `${VAULT_LOCAL_KEY_PREFIX}${uid}`;
}

export async function getUnlockedExtensionByok(): Promise<ByokCredentials | null> {
  const uid = await getActiveUserId();
  const stored = (await sessionGet(SESSION_UNLOCKED_KEY)) as
    { userId: string; credentials: ByokCredentials } | undefined;
  if (stored && stored.userId === uid) {
    return stored.credentials;
  }

  const deviceVault = await readDeviceVault(`${VAULT_LOCAL_KEY_PREFIX}${uid}`).catch(() => null);
  if (!deviceVault) {
    return null;
  }
  try {
    const credentials = await decryptByokWithDeviceKey(deviceVault, deviceVault.cryptoKey);
    await sessionSet(SESSION_UNLOCKED_KEY, { userId: uid, credentials });
    return credentials;
  } catch {
    return null;
  }
}

export async function getExtensionByokStatus(): Promise<ExtensionByokStatus> {
  const key = await getActiveUserVaultKey();
  const [localData, deviceVault, unlocked] = await Promise.all([
    localGet([key]),
    readDeviceVault(key).catch(() => null),
    getUnlockedExtensionByok(),
  ]);
  const parsedPassphrase = EncryptedByokVaultSchema.safeParse(localData[key]);
  const passphraseVault: EncryptedByokVault | null = parsedPassphrase.success
    ? parsedPassphrase.data
    : null;

  const hasDeviceVault = Boolean(deviceVault);
  const hasPassphraseVault = Boolean(passphraseVault);

  return {
    unlocked: Boolean(unlocked),
    hasVault: hasDeviceVault || hasPassphraseVault,
    mode: hasDeviceVault ? 'device' : hasPassphraseVault ? 'passphrase' : undefined,
    provider: unlocked?.provider ?? deviceVault?.providerHint ?? passphraseVault?.providerHint,
    model: unlocked?.model ?? deviceVault?.modelHint ?? passphraseVault?.modelHint,
  };
}

export async function saveDeviceBoundExtensionByok(
  credentials: ByokCredentials,
): Promise<ExtensionByokStatus> {
  const validated = ByokCredentialsSchema.parse(credentials);
  const uid = await getActiveUserId();
  const key = `${VAULT_LOCAL_KEY_PREFIX}${uid}`;
  const deviceKey = await generateDeviceAesKey();
  const cipher = await encryptByokWithDeviceKey(validated, deviceKey);
  await Promise.all([
    writeDeviceVault(key, { ...cipher, cryptoKey: deviceKey }),
    localRemove([key]),
    sessionSet(SESSION_UNLOCKED_KEY, { userId: uid, credentials: validated }),
  ]);
  return getExtensionByokStatus();
}

export async function saveAndUnlockExtensionByok(
  credentials: ByokCredentials,
  passphrase: string,
): Promise<ExtensionByokStatus> {
  const validated = ByokCredentialsSchema.parse(credentials);
  const uid = await getActiveUserId();
  const key = `${VAULT_LOCAL_KEY_PREFIX}${uid}`;
  const encrypted = await encryptByokVault(validated, passphrase);
  await Promise.all([
    localSet({ [key]: encrypted }),
    deleteDeviceVault(key),
    sessionSet(SESSION_UNLOCKED_KEY, { userId: uid, credentials: validated }),
  ]);
  return getExtensionByokStatus();
}

export async function unlockExtensionByok(passphrase: string): Promise<ExtensionByokStatus> {
  const uid = await getActiveUserId();
  const key = `${VAULT_LOCAL_KEY_PREFIX}${uid}`;
  const deviceVault = await readDeviceVault(key).catch(() => null);
  if (deviceVault) {
    const credentials = await decryptByokWithDeviceKey(deviceVault, deviceVault.cryptoKey);
    await sessionSet(SESSION_UNLOCKED_KEY, { userId: uid, credentials });
    return getExtensionByokStatus();
  }

  const data = await localGet([key]);
  const parsed = EncryptedByokVaultSchema.safeParse(data[key]);
  if (!parsed.success) {
    throw new Error('No encrypted API key saved for this account.');
  }
  const credentials = await decryptByokVault(parsed.data, passphrase);
  await sessionSet(SESSION_UNLOCKED_KEY, { userId: uid, credentials });
  return getExtensionByokStatus();
}

export async function lockExtensionByokVault(): Promise<ExtensionByokStatus> {
  await sessionRemove(SESSION_UNLOCKED_KEY);
  const key = await getActiveUserVaultKey();
  const [localData, deviceVault] = await Promise.all([
    localGet([key]),
    readDeviceVault(key).catch(() => null),
  ]);
  const parsedPassphrase = EncryptedByokVaultSchema.safeParse(localData[key]);
  const passphraseVault: EncryptedByokVault | null = parsedPassphrase.success
    ? parsedPassphrase.data
    : null;
  return {
    unlocked: false,
    hasVault: Boolean(deviceVault || passphraseVault),
    mode: deviceVault ? 'device' : passphraseVault ? 'passphrase' : undefined,
    provider: deviceVault?.providerHint ?? passphraseVault?.providerHint,
    model: deviceVault?.modelHint ?? passphraseVault?.modelHint,
  };
}

export async function deleteExtensionByokVault(): Promise<ExtensionByokStatus> {
  const key = await getActiveUserVaultKey();
  await Promise.all([
    localRemove([key]),
    deleteDeviceVault(key),
    sessionRemove(SESSION_UNLOCKED_KEY),
  ]);
  return getExtensionByokStatus();
}

export async function syncExtensionByokFromWeb(
  payload: ExtensionByokSyncPayload,
): Promise<ExtensionByokStatus> {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid BYOK sync payload');
  }
  if (payload.mode === 'device') {
    return saveDeviceBoundExtensionByok(payload.credentials);
  }
  if (payload.mode === 'passphrase') {
    const validatedVault = EncryptedByokVaultSchema.parse(payload.vault);
    const key = await getActiveUserVaultKey();
    await Promise.all([
      localSet({ [key]: validatedVault }),
      deleteDeviceVault(key),
      sessionRemove(SESSION_UNLOCKED_KEY),
    ]);
    return getExtensionByokStatus();
  }
  throw new Error('Unsupported BYOK vault mode');
}
