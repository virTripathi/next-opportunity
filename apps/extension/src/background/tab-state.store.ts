import type {
  AutofillProposalItem,
  ExtensionIngestResponse,
  ExtensionJobDetectionResult,
  ExtensionProfileDetectionResult,
  ExtractedJobData,
  FillExecutionReport,
  JobContextBreadcrumb,
  JobFormGateResult,
  PendingSubmitSavePayload,
  ResolveProfileResponse,
} from '@runglane/shared-types';

export type TabPipelineStatus =
  'idle' | 'detecting' | 'detected' | 'not_job' | 'ranking' | 'completed' | 'error';

export interface TabAutofillState {
  gate: JobFormGateResult | null;
  proposals: AutofillProposalItem[];
  lastReport: FillExecutionReport | null;
  canUndo: boolean;
  scannedAt?: number;
  lastAiMeta?: { provider: string; model: string } | null;
  pendingSaveAnswers?: PendingSubmitSavePayload | null;
  authRequired?: boolean;
}

export type TailoredMaterialStatus = 'idle' | 'loading' | 'generating' | 'ready' | 'error';

export interface TailoredMaterialSlotState<TData = unknown> {
  status: TailoredMaterialStatus;
  data: TData | null;
  error: string | null;
  errorCode?: string;
  startedAt?: number;
}

export interface TabTailoredMaterialsState {
  jobId: string;
  items: Record<string, TailoredMaterialSlotState<unknown>>;
  cacheLoaded?: boolean;
  cacheError?: string | null;
}

export interface TabSessionState {
  tabId: number;
  url?: string;
  status: TabPipelineStatus;
  detection: ExtensionJobDetectionResult | null;
  profileDetection?: ExtensionProfileDetectionResult | null;
  outreachResolve?: ResolveProfileResponse | null;
  outreachError?: string | null;
  saveResult: ExtensionIngestResponse | null;
  isFromDb?: boolean;
  error: string | null;
  updatedAt: number;
  quotaExceeded?: boolean;
  quotaResetAt?: string | null;
  byokRequired?: boolean;
  autofill?: TabAutofillState;
  tailoredMaterials?: TabTailoredMaterialsState | null;
}

const BREADCRUMB_TTL_MS = 60 * 60 * 1000;
const CROSS_TAB_BREADCRUMB_TTL_MS = 5 * 60 * 1000;
const FRAME_DISCOVERY_TIMEOUT_MS = 2500;
const FRAME_MESSAGE_TIMEOUT_MS = 5000;
const FRAME_INJECT_TIMEOUT_MS = 3000;

const tabStateWriteLocks = new Map<number, Promise<void>>();
const trackedTabIds = new Set<number>();
const memorySessionMap = new Map<string, unknown>();

const memorySessionFallback: chrome.storage.StorageArea = {
  get: ((keys: any, cb?: (res: Record<string, any>) => void) => {
    const out: Record<string, any> = {};
    if (Array.isArray(keys)) {
      for (const k of keys) {
        if (memorySessionMap.has(k)) out[k] = memorySessionMap.get(k);
      }
    } else if (typeof keys === 'string') {
      if (memorySessionMap.has(keys)) out[keys] = memorySessionMap.get(keys);
    } else if (keys === null || keys === undefined) {
      for (const [k, v] of memorySessionMap.entries()) out[k] = v;
    }
    cb?.(out);
    return Promise.resolve(out);
  }) as any,
  set: ((items: Record<string, any>, cb?: () => void) => {
    for (const [k, v] of Object.entries(items)) {
      memorySessionMap.set(k, v);
    }
    cb?.();
    return Promise.resolve();
  }) as any,
  remove: ((keys: string | string[], cb?: () => void) => {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const k of list) {
      memorySessionMap.delete(k);
    }
    cb?.();
    return Promise.resolve();
  }) as any,
  clear: ((cb?: () => void) => {
    memorySessionMap.clear();
    cb?.();
    return Promise.resolve();
  }) as any,
  getBytesInUse: ((_keys: any, cb?: (bytes: number) => void) => {
    cb?.(0);
    return Promise.resolve(0);
  }) as any,
  getKeys: ((cb?: (keys: string[]) => void) => {
    const keys = Array.from(memorySessionMap.keys());
    cb?.(keys);
    return Promise.resolve(keys);
  }) as any,
  setAccessLevel: (() => Promise.resolve()) as any,
  onChanged: {
    addListener: () => undefined,
    removeListener: () => undefined,
    hasListener: () => false,
    hasListeners: () => false,
    addRules: () => undefined,
    getRules: () => undefined,
    removeRules: () => undefined,
  } as any,
};

export function getSessionStorage(): chrome.storage.StorageArea | null {
  if (typeof chrome !== 'undefined' && chrome.storage?.session) {
    return chrome.storage.session;
  }
  return memorySessionFallback;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, onTimeout: () => T): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(onTimeout());
      }
    }, timeoutMs);

    promise.then(
      (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      },
      (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      },
    );
  });
}

const STORAGE_OP_TIMEOUT_MS = 2500;

export function storageGet(
  storage: chrome.storage.StorageArea,
  keys: string | string[] | null,
): Promise<Record<string, any>> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (res?: Record<string, any>) => {
      if (!settled) {
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        void (typeof chrome !== 'undefined' ? chrome.runtime?.lastError : undefined);
        resolve(res && typeof res === 'object' ? res : {});
      }
    };
    timer = setTimeout(() => done({}), STORAGE_OP_TIMEOUT_MS);
    try {
      const maybePromise = (storage.get as any)(keys, done);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(done, () => done({}));
      }
    } catch {
      done({});
    }
  });
}

export function storageSet(
  storage: chrome.storage.StorageArea,
  items: Record<string, unknown>,
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      if (!settled) {
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        void (typeof chrome !== 'undefined' ? chrome.runtime?.lastError : undefined);
        resolve();
      }
    };
    timer = setTimeout(done, STORAGE_OP_TIMEOUT_MS);
    try {
      const maybePromise = (storage.set as any)(items, done);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(
          () => done(),
          () => done(),
        );
      } else if ((storage.set as (...args: unknown[]) => unknown).length < 2) {
        done();
      }
    } catch {
      done();
    }
  });
}

export function storageRemove(
  storage: chrome.storage.StorageArea,
  keys: string | string[],
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      if (!settled) {
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        void (typeof chrome !== 'undefined' ? chrome.runtime?.lastError : undefined);
        resolve();
      }
    };
    timer = setTimeout(done, STORAGE_OP_TIMEOUT_MS);
    try {
      const maybePromise = (storage.remove as any)(keys, done);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(
          () => done(),
          () => done(),
        );
      } else if ((storage.remove as (...args: unknown[]) => unknown).length < 2) {
        done();
      }
    } catch {
      done();
    }
  });
}

export async function getTabState(tabId: number): Promise<TabSessionState | null> {
  const storage = getSessionStorage();
  if (!storage) return null;
  const key = `tab_state_${tabId}`;
  const res = await storageGet(storage, [key]);
  return res?.[key] || null;
}

export async function mutateTabState(
  tabId: number,
  updater: (existing: TabSessionState) => Partial<TabSessionState> | null,
): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  trackedTabIds.add(tabId);

  const previous = tabStateWriteLocks.get(tabId) ?? Promise.resolve();
  const nextWrite = previous
    .catch(() => undefined)
    .then(async () => {
      const key = `tab_state_${tabId}`;
      const existing: TabSessionState = (await getTabState(tabId)) || {
        tabId,
        status: 'idle',
        detection: null,
        saveResult: null,
        error: null,
        updatedAt: Date.now(),
      };

      const patch = updater(existing);
      if (!patch) return;

      const updated: TabSessionState = {
        ...existing,
        ...patch,
        tabId,
        updatedAt: Date.now(),
      };

      await storageSet(storage, { [key]: updated });
    });

  tabStateWriteLocks.set(tabId, nextWrite);
  return nextWrite;
}

export async function setTabState(tabId: number, state: Partial<TabSessionState>): Promise<void> {
  return mutateTabState(tabId, () => state);
}

export async function clearTabState(tabId: number): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  trackedTabIds.delete(tabId);
  await storageRemove(storage, [`tab_state_${tabId}`]);
}

export async function clearAllSessionState(): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;

  if (typeof (storage as { clear?: (cb?: () => void) => unknown }).clear === 'function') {
    trackedTabIds.clear();
    await new Promise<void>((resolve) => {
      const maybePromise = (storage as { clear: (cb?: () => void) => unknown }).clear(() =>
        resolve(),
      );
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        (maybePromise as Promise<unknown>).then(() => resolve()).catch(() => resolve());
      }
    });
    return;
  }

  const keysToRemove = new Set<string>(['autofill_profile_bundle', 'latest_job_breadcrumb']);
  for (const tabId of trackedTabIds) {
    keysToRemove.add(`tab_state_${tabId}`);
    keysToRemove.add(`form_frames_${tabId}`);
    keysToRemove.add(`job_breadcrumb_${tabId}`);
  }

  if (typeof storage.get === 'function') {
    await new Promise<void>((resolve) => {
      try {
        storage.get(null as unknown as string[], (allItems) => {
          if (allItems && typeof allItems === 'object') {
            for (const k of Object.keys(allItems)) {
              if (
                k.startsWith('tab_state_') ||
                k.startsWith('form_frames_') ||
                k.startsWith('job_breadcrumb_')
              ) {
                keysToRemove.add(k);
              }
            }
          }
          resolve();
        });
      } catch {
        resolve();
      }
    });
  }

  trackedTabIds.clear();
  await new Promise<void>((resolve) => {
    storage.remove(Array.from(keysToRemove), () => resolve());
  });
}

export async function saveJobBreadcrumb(tabId: number, job: ExtractedJobData): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  trackedTabIds.add(tabId);
  const breadcrumb: JobContextBreadcrumb = {
    title: job.title,
    company: job.company,
    canonicalUrl: job.canonicalUrl,
    applyUrl: job.applyUrl ?? null,
    description: job.description ?? null,
    capturedAt: Date.now(),
  };
  await storageSet(storage, {
    [`job_breadcrumb_${tabId}`]: breadcrumb,
    latest_job_breadcrumb: breadcrumb,
  });
}

export async function getJobBreadcrumb(tabId: number): Promise<JobContextBreadcrumb | null> {
  const storage = getSessionStorage();
  if (!storage) return null;
  const res = await storageGet(storage, [`job_breadcrumb_${tabId}`, 'latest_job_breadcrumb']);
  return res?.[`job_breadcrumb_${tabId}`] || res?.latest_job_breadcrumb || null;
}

export async function hasActiveJobBreadcrumb(tabId: number): Promise<boolean> {
  const storage = getSessionStorage();
  if (!storage) return false;
  const res = await storageGet(storage, [`job_breadcrumb_${tabId}`, 'latest_job_breadcrumb']);
  const tabCandidate: JobContextBreadcrumb | undefined = res?.[`job_breadcrumb_${tabId}`];
  if (tabCandidate) {
    return Date.now() - tabCandidate.capturedAt <= BREADCRUMB_TTL_MS;
  }
  const globalCandidate: JobContextBreadcrumb | undefined = res?.latest_job_breadcrumb;
  if (globalCandidate) {
    return Date.now() - globalCandidate.capturedAt <= CROSS_TAB_BREADCRUMB_TTL_MS;
  }
  return false;
}

export async function registerFormFrame(tabId: number, frameId: number): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  trackedTabIds.add(tabId);
  const key = `form_frames_${tabId}`;
  const res = await storageGet(storage, [key]);
  const existing = Array.isArray(res?.[key]) ? res[key] : [0];
  if (!existing.includes(frameId)) {
    await storageSet(storage, { [key]: [...existing, frameId] });
  }
}

export async function clearFormFrames(tabId: number): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  await storageRemove(storage, [`form_frames_${tabId}`]);
}

export async function clearTabNavigationArtifacts(tabId: number): Promise<void> {
  const storage = getSessionStorage();
  if (!storage) return;
  await storageRemove(storage, [`form_frames_${tabId}`, `job_breadcrumb_${tabId}`]);
}

export async function discoverTabFrameIds(tabId: number): Promise<number[]> {
  const frameIds = new Set<number>([0]);
  const storage = getSessionStorage();
  if (storage) {
    const res = await storageGet(storage, [`form_frames_${tabId}`]);
    const storedFrames = Array.isArray(res?.[`form_frames_${tabId}`])
      ? res[`form_frames_${tabId}`]
      : [];
    for (const id of storedFrames) frameIds.add(id);
  }

  if (typeof chrome !== 'undefined' && chrome.scripting?.executeScript) {
    try {
      const results = await withTimeout(
        chrome.scripting.executeScript({
          target: { tabId, allFrames: true },
          injectImmediately: true,
          func: () => true,
        }),
        FRAME_DISCOVERY_TIMEOUT_MS,
        () => [],
      );
      for (const r of results) {
        if (typeof r.frameId === 'number') {
          frameIds.add(r.frameId);
        }
      }
    } catch {
      // Fall back to registered frames if host scripting is restricted on an iframe
    }
  }

  return Array.from(frameIds);
}

export interface FrameMessageOutcome<T> {
  data: T | null;
  error?: string;
}

async function sendFrameMessageOnce<T = any>(
  tabId: number,
  frameId: number,
  message: Record<string, unknown>,
): Promise<FrameMessageOutcome<T>> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ data: null, error: 'Timed out waiting for page frame response' });
      }
    }, FRAME_MESSAGE_TIMEOUT_MS);

    const finish = (outcome: FrameMessageOutcome<T>) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(outcome);
      }
    };

    try {
      chrome.tabs.sendMessage(tabId, message, { frameId }, (res) => {
        const lastErr = chrome.runtime.lastError?.message;
        if (lastErr) {
          finish({ data: null, error: lastErr });
          return;
        }
        if (!res?.success) {
          finish({ data: null, error: res?.error || 'Frame script failed to respond' });
          return;
        }
        finish({ data: res.data as T });
      });
    } catch (err) {
      finish({
        data: null,
        error: err instanceof Error ? err.message : String(err || 'Failed to message frame'),
      });
    }
  });
}

async function ensureFrameContentScript(tabId: number, frameId: number): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.scripting?.executeScript) return false;
  try {
    return await withTimeout(
      chrome.scripting
        .executeScript({
          target: { tabId, frameIds: [frameId] },
          injectImmediately: true,
          files: ['content.js'],
        })
        .then(() => true),
      FRAME_INJECT_TIMEOUT_MS,
      () => false,
    );
  } catch {
    return false;
  }
}

export async function sendMessageToFrameWithOutcome<T = any>(
  tabId: number,
  frameId: number,
  message: Record<string, unknown>,
): Promise<FrameMessageOutcome<T>> {
  const first = await sendFrameMessageOnce<T>(tabId, frameId, message);
  if (first.data !== null) return first;

  const isMissingReceiver =
    !first.error ||
    /receiving end does not exist|could not establish connection/i.test(first.error);

  if (isMissingReceiver && (await ensureFrameContentScript(tabId, frameId))) {
    return sendFrameMessageOnce<T>(tabId, frameId, message);
  }

  return first;
}

export async function sendMessageToFrame<T = any>(
  tabId: number,
  frameId: number,
  message: Record<string, unknown>,
): Promise<T | null> {
  const outcome = await sendMessageToFrameWithOutcome<T>(tabId, frameId, message);
  return outcome.data;
}
