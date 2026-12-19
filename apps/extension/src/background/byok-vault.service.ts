import {
  decryptByokVault,
  encryptByokVault,
  EncryptedByokVaultSchema,
  type ByokCredentials,
  type ByokProvider,
  type EncryptedByokVault,
} from '@nextop/shared-types';

const VAULT_LOCAL_KEY_PREFIX = 'byokVault_';
const SESSION_UNLOCKED_KEY = 'byokUnlockedSession';

export interface ExtensionByokStatus {
  unlocked: boolean;
  hasVault: boolean;
  provider?: ByokProvider;
  model?: string;
}

const memoryLocal = new Map<string, unknown>();
const memorySession = new Map<string, unknown>();

function localGet(keys: string[]): Promise<Record<string, any>> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
    return new Promise((resolve) => {
      try {
        const maybe = (chrome.storage.local.get as any)(keys, (res: Record<string, any>) =>
          resolve(res || {}),
        );
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(
            (res: Record<string, any>) => resolve(res || {}),
            () => resolve({}),
          );
        }
      } catch {
        resolve({});
      }
    });
  }
  const out: Record<string, any> = {};
  for (const k of keys) {
    if (memoryLocal.has(k)) out[k] = memoryLocal.get(k);
  }
  return Promise.resolve(out);
}

function localSet(items: Record<string, any>): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
    return new Promise((resolve) => {
      try {
        const maybe = (chrome.storage.local.set as any)(items, () => resolve());
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(
            () => resolve(),
            () => resolve(),
          );
        }
      } catch {
        resolve();
      }
    });
  }
  for (const [k, v] of Object.entries(items)) {
    memoryLocal.set(k, v);
  }
  return Promise.resolve();
}

function localRemove(keys: string[]): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local?.remove) {
    return new Promise((resolve) => {
      try {
        const maybe = (chrome.storage.local.remove as any)(keys, () => resolve());
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(
            () => resolve(),
            () => resolve(),
          );
        }
      } catch {
        resolve();
      }
    });
  }
  for (const k of keys) {
    memoryLocal.delete(k);
  }
  return Promise.resolve();
}

function sessionGet(key: string): Promise<any> {
  if (typeof chrome !== 'undefined' && chrome.storage?.session?.get) {
    return new Promise((resolve) => {
      try {
        const maybe = (chrome.storage.session.get as any)([key], (res: Record<string, any>) =>
          resolve(res?.[key]),
        );
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(
            (res: Record<string, any>) => resolve(res?.[key]),
            () => resolve(undefined),
          );
        }
      } catch {
        resolve(undefined);
      }
    });
  }
  return Promise.resolve(memorySession.get(key));
}

function sessionSet(key: string, val: any): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.session?.set) {
    return new Promise((resolve) => {
      try {
        const maybe = (chrome.storage.session.set as any)({ [key]: val }, () => resolve());
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(
            () => resolve(),
            () => resolve(),
          );
        }
      } catch {
        resolve();
      }
    });
  }
  memorySession.set(key, val);
  return Promise.resolve();
}

function sessionRemove(key: string): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.session?.remove) {
    return new Promise((resolve) => {
      try {
        const maybe = (chrome.storage.session.remove as any)([key], () => resolve());
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(
            () => resolve(),
            () => resolve(),
          );
        }
      } catch {
        resolve();
      }
    });
  }
  memorySession.delete(key);
  return Promise.resolve();
}

async function getActiveUserVaultKey(): Promise<string> {
  const local = await localGet(['userId']);
  const uid =
    typeof local.userId === 'string' && local.userId.trim() ? local.userId.trim() : 'default';
  return `${VAULT_LOCAL_KEY_PREFIX}${uid}`;
}

export async function getUnlockedExtensionByok(): Promise<ByokCredentials | null> {
  const local = await localGet(['userId']);
  const uid =
    typeof local.userId === 'string' && local.userId.trim() ? local.userId.trim() : 'default';
  const stored = (await sessionGet(SESSION_UNLOCKED_KEY)) as
    { userId: string; credentials: ByokCredentials } | undefined;
  if (!stored || stored.userId !== uid) {
    return null;
  }
  return stored.credentials;
}

export async function getExtensionByokStatus(): Promise<ExtensionByokStatus> {
  const key = await getActiveUserVaultKey();
  const [localData, unlocked] = await Promise.all([localGet([key]), getUnlockedExtensionByok()]);
  const parsed = EncryptedByokVaultSchema.safeParse(localData[key]);
  const vault: EncryptedByokVault | null = parsed.success ? parsed.data : null;

  return {
    unlocked: Boolean(unlocked),
    hasVault: Boolean(vault),
    provider: unlocked?.provider ?? vault?.providerHint,
    model: unlocked?.model ?? vault?.modelHint,
  };
}

export async function saveAndUnlockExtensionByok(
  credentials: ByokCredentials,
  passphrase: string,
): Promise<ExtensionByokStatus> {
  const local = await localGet(['userId']);
  const uid =
    typeof local.userId === 'string' && local.userId.trim() ? local.userId.trim() : 'default';
  const encrypted = await encryptByokVault(credentials, passphrase);
  await localSet({ [`${VAULT_LOCAL_KEY_PREFIX}${uid}`]: encrypted });
  await sessionSet(SESSION_UNLOCKED_KEY, { userId: uid, credentials });
  return getExtensionByokStatus();
}

export async function unlockExtensionByok(passphrase: string): Promise<ExtensionByokStatus> {
  const local = await localGet(['userId']);
  const uid =
    typeof local.userId === 'string' && local.userId.trim() ? local.userId.trim() : 'default';
  const data = await localGet([`${VAULT_LOCAL_KEY_PREFIX}${uid}`]);
  const parsed = EncryptedByokVaultSchema.safeParse(data[`${VAULT_LOCAL_KEY_PREFIX}${uid}`]);
  if (!parsed.success) {
    throw new Error('No encrypted API key saved for this account.');
  }
  const credentials = await decryptByokVault(parsed.data, passphrase);
  await sessionSet(SESSION_UNLOCKED_KEY, { userId: uid, credentials });
  return getExtensionByokStatus();
}

export async function lockExtensionByokVault(): Promise<ExtensionByokStatus> {
  await sessionRemove(SESSION_UNLOCKED_KEY);
  return getExtensionByokStatus();
}

export async function deleteExtensionByokVault(): Promise<ExtensionByokStatus> {
  const key = await getActiveUserVaultKey();
  await Promise.all([localRemove([key]), sessionRemove(SESSION_UNLOCKED_KEY)]);
  return getExtensionByokStatus();
}
