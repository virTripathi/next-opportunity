import { isSafeHttpUrl } from '@next-opportunity/shared-types';

export const DEFAULT_API_URL = (import.meta.env?.VITE_API_URL || 'http://localhost:3000').replace(
  /\/+$/,
  '',
);

export const DEFAULT_EXTENSION_KEY = (import.meta.env?.VITE_EXTENSION_API_KEY || '').trim();

/**
 * Validates and normalizes a user-configured API base URL by trimming whitespace
 * and stripping trailing slashes. Returns null for non-HTTP(S) or invalid URLs.
 */
export function normalizeApiUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!isSafeHttpUrl(trimmed)) {
    return null;
  }
  return trimmed;
}
