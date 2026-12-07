import { isSafeHttpUrl } from '@next-opportunity/shared-types/url';

function resolveBuildUrl(rawUrl: string | undefined, fallback: string, label: string): string {
  const candidate = (rawUrl || '').trim();
  if (!candidate) {
    return fallback;
  }
  const normalized = candidate.replace(/\/+$/, '');
  if (!isSafeHttpUrl(normalized)) {
    throw new Error(`Invalid ${label} build configuration: expected http:// or https:// URL`);
  }
  return normalized;
}

export const DEFAULT_API_URL = resolveBuildUrl(
  import.meta.env?.VITE_API_URL,
  'http://localhost:3000',
  'VITE_API_URL',
);

export const DEFAULT_WEB_URL = resolveBuildUrl(
  import.meta.env?.VITE_WEB_URL,
  'http://localhost:5173',
  'VITE_WEB_URL',
);

export const DEFAULT_EXTENSION_KEY = (import.meta.env?.VITE_EXTENSION_API_KEY || '').trim();

export function getApiBaseUrl(): string {
  return DEFAULT_API_URL;
}

export function getWebBaseUrl(): string {
  return DEFAULT_WEB_URL;
}

/**
 * Validates and normalizes an HTTP(S) base URL by trimming whitespace
 * and stripping trailing slashes. Returns null for invalid protocols.
 */
export function normalizeApiUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!isSafeHttpUrl(trimmed)) {
    return null;
  }
  return trimmed;
}
