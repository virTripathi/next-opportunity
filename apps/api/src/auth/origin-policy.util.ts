const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1']);

export const DEV_LOOPBACK_ORIGINS: readonly string[] = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

/**
 * Extracts a normalized HTTP(S) or chrome-extension origin string without WHATWG `'null'` leakage.
 */
export function normalizeOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'chrome-extension:' && parsed.hostname) {
      return `chrome-extension://${parsed.hostname.toLowerCase()}`;
    }
    if (parsed.origin && parsed.origin !== 'null') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Normalizes a configured extension ID or `chrome-extension://<id>` origin into its origin form.
 */
export function normalizeExtensionOrigin(extId: string): string | null {
  const normalizedId = extId
    .trim()
    .replace(/^chrome-extension:\/\//i, '')
    .replace(/\/+$/, '');
  return normalizedId ? `chrome-extension://${normalizedId.toLowerCase()}` : null;
}

/**
 * Returns true when the origin is an HTTP(S) loopback origin (`localhost` or `127.0.0.1`).
 */
export function isLoopbackHttpOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      LOOPBACK_HOSTNAMES.has(parsed.hostname)
    );
  } catch {
    return false;
  }
}
