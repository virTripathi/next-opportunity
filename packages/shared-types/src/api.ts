import { z } from 'zod';

/**
 * Validates that a string is a syntactically valid HTTP or HTTPS URL.
 */
export function isSafeHttpUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') {
    return false;
  }
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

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
