import {
  BYOK_HEADER_NAME,
  encodeByokHeader,
  normalizeNetworkFetchError,
} from '@runglane/shared-types';
import { DEFAULT_EXTENSION_KEY, getApiBaseUrl } from '../utils/config';
import { getUnlockedExtensionByok, lockExtensionByokVault } from './byok-vault.service';
import { restrictLocalStorage } from '../utils/trusted-storage';
import { clearAllSessionState, storageGet, storageRemove } from './tab-state.store';

export class ExtensionApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly errorCode?: string,
  ) {
    super(message);
    this.name = 'ExtensionApiError';
  }
}

export interface StoredAuthTokens {
  accessToken?: string;
  refreshToken?: string;
  userId?: string;
  userEmail?: string;
}

export interface RefreshTokenPayload {
  accessToken: string;
  refreshToken?: string;
}

interface RefreshAttemptResult {
  payload: RefreshTokenPayload | null;
  errorMessage?: string;
}

let inFlightRefresh: Promise<RefreshAttemptResult> | null = null;

const AUTH_REFRESH_TIMEOUT_MS = 10000;
const API_FETCH_TIMEOUT_MS = 15000;

export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    try {
      return await fetch(url, init);
    } catch (err) {
      throw normalizeNetworkFetchError(err);
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request timed out while contacting the server. Please try again.');
    }
    throw normalizeNetworkFetchError(err);
  } finally {
    clearTimeout(timer);
  }
}

export async function readLocalAuthStorage(): Promise<StoredAuthTokens> {
  if (typeof chrome === 'undefined' || typeof chrome.storage?.local?.get !== 'function') {
    return {};
  }
  const keys = ['accessToken', 'refreshToken', 'userId', 'userEmail'];
  return (await storageGet(
    chrome.storage.local as chrome.storage.StorageArea,
    keys,
  )) as StoredAuthTokens;
}

export async function hasStoredAuthToken(): Promise<boolean> {
  const stored = await readLocalAuthStorage();
  return Boolean(stored.accessToken?.trim() || stored.refreshToken?.trim());
}

export async function clearAuthSession(): Promise<void> {
  if (typeof chrome !== 'undefined' && typeof chrome.storage?.local?.remove === 'function') {
    await storageRemove(chrome.storage.local as chrome.storage.StorageArea, [
      'accessToken',
      'refreshToken',
      'userId',
      'userEmail',
      'connectedWebUrl',
      'apiUrl',
      'extensionApiKey',
      'rankingQuotaResetAt',
    ]);
  }
  await Promise.all([clearAllSessionState(), lockExtensionByokVault()]);
}

export async function getExtensionHeaders(
  extraHeaders: Record<string, string> = {},
  options: { strictJwt?: boolean; accessTokenOverride?: string } = {},
): Promise<Record<string, string>> {
  const stored = await readLocalAuthStorage();
  const extensionKey = options.strictJwt ? '' : DEFAULT_EXTENSION_KEY;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extensionKey ? { 'x-extension-key': extensionKey } : {}),
    ...extraHeaders,
  };

  const token = (options.accessTokenOverride ?? stored.accessToken ?? '').trim();
  if (token && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (token && !headers[BYOK_HEADER_NAME]) {
    const byokCreds = await getUnlockedExtensionByok().catch(() => null);
    if (byokCreds) {
      headers[BYOK_HEADER_NAME] = encodeByokHeader(byokCreds);
    }
  }
  return headers;
}

/**
 * Single-flight refresh token rotation mutex so concurrent 401 responses
 * never replay a rotated refresh token and revoke the token family.
 */
async function refreshTokensWithReason(
  currRefreshToken: string,
  apiUrl = getApiBaseUrl(),
): Promise<RefreshAttemptResult> {
  if (!currRefreshToken?.trim()) {
    return {
      payload: null,
      errorMessage: 'Your session has expired. Please sign in again.',
    };
  }

  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async (): Promise<RefreshAttemptResult> => {
    try {
      const res = await fetchWithTimeout(
        `${apiUrl}/auth/refresh`,
        {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: currRefreshToken }),
        },
        AUTH_REFRESH_TIMEOUT_MS,
      );

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          await clearAuthSession();
          return {
            payload: null,
            errorMessage: 'Your session has expired. Please sign in again.',
          };
        }
        if (res.status === 429) {
          return {
            payload: null,
            errorMessage:
              'Too many authentication refresh attempts. Please wait a moment and try again.',
          };
        }
        return {
          payload: null,
          errorMessage: `Session refresh failed (HTTP ${res.status}). Please try again.`,
        };
      }

      const data = await res.json();
      const payload = (data?.data || data) as RefreshTokenPayload | undefined;
      if (payload?.accessToken) {
        if (typeof chrome !== 'undefined' && chrome.storage?.local?.set) {
          await restrictLocalStorage();
          await chrome.storage.local.set({
            accessToken: payload.accessToken,
            ...(payload.refreshToken ? { refreshToken: payload.refreshToken } : {}),
          });
        }
        return { payload };
      }

      await clearAuthSession();
      return {
        payload: null,
        errorMessage: 'Your session has expired. Please sign in again.',
      };
    } catch (error) {
      return {
        payload: null,
        errorMessage: error instanceof Error ? error.message : String(error),
      };
    }
  })().finally(() => {
    inFlightRefresh = null;
  });

  return inFlightRefresh;
}

export async function refreshTokens(
  currRefreshToken: string,
  apiUrl = getApiBaseUrl(),
): Promise<RefreshTokenPayload | null> {
  const result = await refreshTokensWithReason(currRefreshToken, apiUrl);
  return result.payload;
}

export async function logoutSession(): Promise<void> {
  const apiUrl = getApiBaseUrl();
  try {
    const stored = await readLocalAuthStorage();
    if (stored.refreshToken) {
      await fetchWithTimeout(
        `${apiUrl}/auth/logout`,
        {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: stored.refreshToken }),
        },
        AUTH_REFRESH_TIMEOUT_MS,
      ).catch(() => undefined);
    }
  } finally {
    await clearAuthSession();
  }
}

export async function exchangeExtensionCode(
  code: string,
  connectedWebUrl?: string,
): Promise<{ id: string; email: string }> {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length < 16) {
    throw new Error('Invalid extension handoff code.');
  }

  const apiUrl = getApiBaseUrl();
  const res = await fetchWithTimeout(
    `${apiUrl}/auth/extension-exchange`,
    {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: trimmed }),
    },
    AUTH_REFRESH_TIMEOUT_MS,
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.message || data?.error || `Handoff failed (HTTP ${res.status})`;
    throw new Error(typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg));
  }

  const payload = data?.data || data;
  if (!payload?.accessToken || !payload?.user?.id || !payload?.user?.email) {
    throw new Error('Unexpected response format during extension sign-in handoff.');
  }

  let safeConnectedOrigin: string | undefined;
  if (connectedWebUrl) {
    try {
      const parsed = new URL(connectedWebUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safeConnectedOrigin = parsed.origin;
      }
    } catch {
      safeConnectedOrigin = undefined;
    }
  }

  await restrictLocalStorage();
  await clearAllSessionState();
  await chrome.storage.local.set({
    accessToken: payload.accessToken,
    refreshToken: payload.refreshToken ?? null,
    userId: payload.user.id,
    userEmail: payload.user.email,
    connectedWebUrl: safeConnectedOrigin ?? null,
  });

  return { id: payload.user.id, email: payload.user.email };
}

export interface ExtensionFetchOptions {
  strictJwt?: boolean;
  requireAuth?: boolean;
  timeoutMs?: number;
}

export interface ExtensionBinaryResponse {
  base64: string;
  mimeType: string;
  fileName: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function extractSafeFilename(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) return fallback;
  const match = contentDisposition.match(/filename="?([^";\r\n]+)"?/i);
  const candidate = match?.[1]?.trim();
  if (!candidate) return fallback;
  const sanitized = candidate.replace(/[\\/]+/g, '-').replace(/["<>:|?*]+/g, '');
  return sanitized || fallback;
}

async function fetchWithAuthRetry(
  path: string,
  init: RequestInit = {},
  options: ExtensionFetchOptions = {},
): Promise<Response> {
  const apiUrl = getApiBaseUrl();
  const timeoutMs = options.timeoutMs ?? API_FETCH_TIMEOUT_MS;
  const stored = await readLocalAuthStorage();
  let accessToken = stored.accessToken?.trim();
  const refreshToken = stored.refreshToken?.trim();

  if (options.requireAuth && !accessToken && !refreshToken) {
    throw new Error('Authentication required. Please sign in to continue.');
  }

  if (!accessToken && refreshToken) {
    const refreshed = await refreshTokensWithReason(refreshToken, apiUrl);
    if (refreshed.payload?.accessToken) {
      accessToken = refreshed.payload.accessToken;
    } else if (options.requireAuth) {
      throw new Error(refreshed.errorMessage || 'Your session has expired. Please sign in again.');
    }
  }

  const doFetch = async (token?: string) =>
    fetchWithTimeout(
      `${apiUrl}${path}`,
      {
        ...init,
        credentials: 'omit',
        headers: await getExtensionHeaders((init.headers as Record<string, string>) || {}, {
          strictJwt: options.strictJwt,
          accessTokenOverride: token,
        }),
      },
      timeoutMs,
    );

  let res = await doFetch(accessToken);

  if (res.status === 401 && refreshToken) {
    const latest = await readLocalAuthStorage();
    const latestAccess = latest.accessToken?.trim();
    const latestRefresh = latest.refreshToken?.trim();

    if (latestAccess && latestAccess !== accessToken) {
      accessToken = latestAccess;
      res = await doFetch(accessToken);
    } else if (!latestRefresh) {
      throw new Error('Your session has expired. Please sign in again.');
    } else {
      const refreshed = await refreshTokensWithReason(latestRefresh, apiUrl);
      if (refreshed.payload?.accessToken) {
        accessToken = refreshed.payload.accessToken;
        res = await doFetch(accessToken);
      } else {
        throw new Error(
          refreshed.errorMessage || 'Your session has expired. Please sign in again.',
        );
      }
    }
  }

  return res;
}

async function throwResponseError(res: Response, requireAuth?: boolean): Promise<never> {
  if (res.status === 401 && requireAuth) {
    await clearAuthSession();
  }
  const data = await res.json().catch(() => ({}));
  const errorMsg = data?.message || data?.error || `Server returned HTTP ${res.status}`;
  throw new ExtensionApiError(
    typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg),
    res.status,
    typeof data?.error === 'string' ? data.error : undefined,
  );
}

export async function authorizedExtensionFetch<T>(
  path: string,
  init: RequestInit = {},
  options: ExtensionFetchOptions = {},
): Promise<T> {
  const res = await fetchWithAuthRetry(path, init, options);
  if (!res.ok) {
    await throwResponseError(res, options.requireAuth);
  }
  const data = await res.json().catch(() => ({}));
  return (data.data ?? data) as T;
}

export async function authorizedExtensionBinaryFetch(
  path: string,
  defaultFileName: string,
  options: ExtensionFetchOptions = {},
): Promise<ExtensionBinaryResponse> {
  const res = await fetchWithAuthRetry(
    path,
    {
      method: 'GET',
      headers: { Accept: 'application/pdf, application/json' },
    },
    options,
  );
  if (!res.ok) {
    await throwResponseError(res, options.requireAuth);
  }
  const mimeType = (res.headers.get('content-type') || 'application/pdf').split(';')[0].trim();
  const fileName = extractSafeFilename(res.headers.get('content-disposition'), defaultFileName);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return {
    base64: uint8ToBase64(bytes),
    mimeType: mimeType || 'application/pdf',
    fileName,
  };
}
