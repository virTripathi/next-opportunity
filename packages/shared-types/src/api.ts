import { z } from 'zod';
import { isSafeHttpUrl } from './url';

export { isSafeHttpUrl };

export const HttpUrlSchema = z
  .string()
  .trim()
  .url('A valid HTTP or HTTPS URL is required')
  .refine((val) => isSafeHttpUrl(val), 'URL must use http:// or https:// protocol');

/**
 * Standard validation issue representation.
 */
export interface ApiValidationIssue {
  path: string;
  message: string;
  code?: string;
}

/**
 * Standard API metadata for pagination, counts, filtering, etc.
 */
export interface ApiMeta {
  total?: number;
  limit?: number;
  offset?: number;
  hasMore?: boolean;
}

/**
 * Base properties present in every HTTP response envelope.
 */
export interface BaseApiResponse {
  /** Indicates whether the operation succeeded (true for 2xx, false for 4xx/5xx). */
  success: boolean;

  /** HTTP status code matching the response header. */
  statusCode: number;

  /** Correlated trace ID for end-to-end distributed tracing. */
  traceId: string | null;

  /** ISO 8601 UTC timestamp of response generation. */
  timestamp: string;
}

/**
 * Successful API response envelope.
 */
export interface ApiSuccessResponse<T = unknown> extends BaseApiResponse {
  success: true;
  data: T;
  message?: string;
  meta?: ApiMeta;
}

/**
 * Failed API response envelope.
 */
export interface ApiErrorResponse extends BaseApiResponse {
  success: false;
  data: null;
  error: string;
  message: string;
  issues?: ApiValidationIssue[];
}

/**
 * Single unified API response contract adhering to discriminated union on `success`.
 */
export type ApiResponse<T = unknown> = ApiSuccessResponse<T> | ApiErrorResponse;

const NETWORK_FETCH_ERROR_PATTERN =
  /^(failed to fetch|fetch failed|load failed|networkerror when attempting to fetch resource\.?|network request failed)$/i;

export const NETWORK_OFFLINE_ERROR_MESSAGE =
  'You appear to be offline. Check your internet connection and try again.';

export const NETWORK_UNREACHABLE_ERROR_MESSAGE =
  'Unable to reach the server. Check your internet connection or try again shortly.';

/**
 * Maps browser network-layer fetch failures into plain user-facing messages
 * while preserving non-network errors (HTTP, validation, abort/timeout) unchanged.
 */
export function normalizeNetworkFetchError(err: unknown): unknown {
  if (
    !(err instanceof Error) ||
    err.name !== 'TypeError' ||
    !NETWORK_FETCH_ERROR_PATTERN.test(err.message.trim())
  ) {
    return err;
  }
  const navigatorObj = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
  const message =
    navigatorObj?.onLine === false
      ? NETWORK_OFFLINE_ERROR_MESSAGE
      : NETWORK_UNREACHABLE_ERROR_MESSAGE;
  return new Error(message);
}
