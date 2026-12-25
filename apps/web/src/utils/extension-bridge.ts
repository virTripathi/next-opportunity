import type { ExtensionByokStatusSummary, ExtensionByokSyncPayload } from '@runglane/shared-types';

export const PINNED_EXTENSION_ID = 'bdkbkphbladciffajpifhehagajcglpi';

export type ExtensionBuildVariant = 'local' | 'cloud';

export interface ExtensionMeta {
  variant?: ExtensionBuildVariant;
  version: string;
  extensionId: string | null;
  apiOrigin?: string;
  webOrigin?: string | null;
  fileName?: string;
  sizeBytes: number;
  builtAt: string;
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function detectExtensionVariant(hostname?: string): ExtensionBuildVariant {
  const resolved = (
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  ).toLowerCase();
  return LOOPBACK_HOSTNAMES.has(resolved) ? 'local' : 'cloud';
}

interface ChromeRuntimeBridge {
  sendMessage?: (extensionId: string, message: unknown, callback: (response: any) => void) => void;
  lastError?: { message?: string };
}

function getChromeRuntime(): ChromeRuntimeBridge | null {
  const win = window as unknown as { chrome?: { runtime?: ChromeRuntimeBridge } };
  const runtime = win.chrome?.runtime;
  return runtime && typeof runtime.sendMessage === 'function' ? runtime : null;
}

function sendToExtension<T = unknown>(
  message: Record<string, unknown>,
  timeoutMs = 2500,
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const runtime = getChromeRuntime();
  if (!runtime?.sendMessage) {
    return Promise.resolve({
      ok: false,
      error: 'Chrome extension messaging is unavailable in this browser.',
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, error: 'Extension did not respond.' });
    }, timeoutMs);

    try {
      runtime.sendMessage!(PINNED_EXTENSION_ID, message, (response) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);

        const lastErr = runtime.lastError?.message;
        if (lastErr) {
          resolve({ ok: false, error: lastErr });
          return;
        }
        if (!response?.success) {
          resolve({ ok: false, error: response?.error || 'Extension request failed.' });
          return;
        }
        resolve({ ok: true, data: response.data as T });
      });
    } catch (err) {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve({
          ok: false,
          error: err instanceof Error ? err.message : 'Extension communication failed.',
        });
      }
    }
  });
}

export async function pingExtension(): Promise<{ installed: boolean; version?: string }> {
  const res = await sendToExtension<{ installed: boolean; version?: string }>(
    { type: 'PING_EXTENSION' },
    1200,
  );
  if (res.ok && res.data?.installed) {
    return { installed: true, version: res.data.version };
  }
  return { installed: false };
}

export async function connectExtensionWithCode(
  code: string,
): Promise<{ id: string; email: string }> {
  const res = await sendToExtension<{ id: string; email: string }>(
    { type: 'CONNECT_EXTENSION_WITH_CODE', code },
    5000,
  );
  if (!res.ok || !res.data?.email) {
    throw new Error(res.error || 'Unable to connect the installed Chrome extension.');
  }
  return res.data;
}

export async function syncExtensionByok(
  payload: ExtensionByokSyncPayload,
): Promise<ExtensionByokStatusSummary> {
  const res = await sendToExtension<ExtensionByokStatusSummary>(
    { type: 'SYNC_EXTENSION_BYOK', payload },
    5000,
  );
  if (!res.ok || !res.data?.hasVault || res.data.mode !== payload.mode) {
    throw new Error(res.error || 'Unable to sync AI key to the Chrome extension.');
  }
  return res.data;
}
