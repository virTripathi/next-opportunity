import { HttpClientError } from './http-client.service';

interface GoogleErrorPayload {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    errors?: Array<{ reason?: string; message?: string; domain?: string }>;
  };
}

function tryParseGoogleError(body?: string): GoogleErrorPayload | null {
  if (!body) {
    return null;
  }
  const jsonStart = body.indexOf('{');
  if (jsonStart < 0) {
    return null;
  }
  try {
    return JSON.parse(body.slice(jsonStart)) as GoogleErrorPayload;
  } catch {
    return null;
  }
}

function formatDisabledApiMessage(integrationName: string): string {
  const apiName = integrationName.toLowerCase().includes('gmail')
    ? 'gmail.googleapis.com'
    : integrationName.toLowerCase().includes('drive')
      ? 'drive.googleapis.com'
      : 'the Google API';
  return `${integrationName} API is not enabled in the configured Google Cloud project. Enable ${apiName} in Google Cloud Console and retry.`;
}

function classifyGoogleMessage(
  text: string,
  status: number | undefined,
  integrationName: string,
  parsed: GoogleErrorPayload | null,
): string | null {
  const reason = parsed?.error?.errors?.[0]?.reason;
  const apiStatus = parsed?.error?.status;
  const detail = parsed?.error?.message || text;

  if (
    reason === 'accessNotConfigured' ||
    apiStatus === 'PERMISSION_DENIED' ||
    detail.includes('accessNotConfigured') ||
    detail.includes('PERMISSION_DENIED') ||
    detail.includes('has not been used in project') ||
    detail.includes('is disabled')
  ) {
    return formatDisabledApiMessage(integrationName);
  }

  if (
    status === 401 ||
    apiStatus === 'UNAUTHENTICATED' ||
    detail.toLowerCase().includes('invalid credentials') ||
    detail.toLowerCase().includes('invalid_grant')
  ) {
    return `${integrationName} authorization expired or was revoked. Reconnect your account and retry.`;
  }

  return null;
}

/**
 * Normalizes upstream Google REST API errors (HttpClientError or persisted raw error strings)
 * into clean, truthful messages without raw JSON dumps.
 */
export function formatGoogleUpstreamError(err: unknown, integrationName = 'Google'): string {
  if (err instanceof HttpClientError) {
    const parsed = tryParseGoogleError(err.responseBody);
    const classified = classifyGoogleMessage(
      err.responseBody || err.message,
      err.status,
      integrationName,
      parsed,
    );
    if (classified) {
      return classified;
    }

    const summary = (parsed?.error?.message || err.statusText || 'Upstream service error')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220);

    return err.status > 0
      ? `${integrationName} request failed (HTTP ${err.status}): ${summary}`
      : `${integrationName} request failed: ${summary}`;
  }

  const rawMsg =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : String(err || 'Unknown error');

  const parsed = tryParseGoogleError(rawMsg);
  const statusMatch = rawMsg.match(/status\s+(\d{3})/i);
  const statusNum = parsed?.error?.code ?? (statusMatch ? Number(statusMatch[1]) : undefined);
  const classified = classifyGoogleMessage(rawMsg, statusNum, integrationName, parsed);
  if (classified) {
    return classified;
  }

  if (rawMsg.includes('{')) {
    const cleanPrefix = rawMsg
      .slice(0, rawMsg.indexOf('{'))
      .replace(/[:\s]+$/, '')
      .trim();
    if (parsed?.error?.message) {
      return `${integrationName} request failed${statusNum ? ` (HTTP ${statusNum})` : ''}: ${parsed.error.message.slice(0, 200)}`;
    }
    if (cleanPrefix) {
      return `${integrationName} sync error (${statusNum ? `HTTP ${statusNum}` : 'upstream failure'}). Check Google API permissions and retry.`;
    }
  }

  return rawMsg.replace(/\s+/g, ' ').trim().slice(0, 240);
}
