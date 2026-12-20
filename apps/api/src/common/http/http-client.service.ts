import { Injectable, Logger } from '@nestjs/common';
import { RequestContext } from '../context/request-context';
import { DataRedactor } from '../logger/data-redactor';
import { assertSafeOutboundUrlWithDns, SsrfPolicyError } from './ssrf-guard.util';

export interface HttpRequestOptions {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  headers?: Record<string, string>;
  params?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  timeoutMs?: number;
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  serviceName?: string;
  responseType?: 'json' | 'text' | 'buffer';
  retryCondition?: (error: unknown, attempt: number, response?: Response) => boolean;
  /** Allows connecting to localhost/private-network addresses (e.g., local Ollama). Cloud metadata endpoints remain blocked. */
  allowPrivateNetwork?: boolean;
}

export interface HttpResponse<T = unknown> {
  status: number;
  statusText: string;
  headers: Headers;
  data: T;
  durationMs: number;
  attempts: number;
}

export class HttpClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly statusText: string,
    public readonly responseBody?: string,
    public readonly url?: string,
  ) {
    super(message);
    this.name = 'HttpClientError';
  }
}

/**
 * HttpClientService — enterprise HTTP client wrapper around Node 24 native fetch.
 *
 * Capabilities:
 * 1. Automatic pre-flight and completion logging with duration metrics.
 * 2. Deep data redaction for request/response bodies, query parameters, and headers.
 * 3. Automatic context correlation (injects active x-trace-id header).
 * 4. Conditional exponential backoff with full jitter for transient 5xx, 429, and network drops.
 * 5. Fast-failure on non-retryable 4xx client errors (400, 401, 403, 404).
 */
@Injectable()
export class HttpClientService {
  private readonly logger = new Logger(HttpClientService.name);

  private static readonly DEFAULT_TIMEOUT_MS = 15_000;
  private static readonly DEFAULT_INITIAL_DELAY_MS = 400;
  private static readonly DEFAULT_MAX_DELAY_MS = 8_000;

  async get<T = unknown>(
    url: string,
    options?: Omit<HttpRequestOptions, 'url' | 'method'>,
  ): Promise<HttpResponse<T>> {
    return this.request<T>({ ...options, url, method: 'GET' });
  }

  async post<T = unknown>(
    url: string,
    body?: unknown,
    options?: Omit<HttpRequestOptions, 'url' | 'method' | 'body'>,
  ): Promise<HttpResponse<T>> {
    return this.request<T>({ ...options, url, method: 'POST', body });
  }

  async put<T = unknown>(
    url: string,
    body?: unknown,
    options?: Omit<HttpRequestOptions, 'url' | 'method' | 'body'>,
  ): Promise<HttpResponse<T>> {
    return this.request<T>({ ...options, url, method: 'PUT', body });
  }

  async patch<T = unknown>(
    url: string,
    body?: unknown,
    options?: Omit<HttpRequestOptions, 'url' | 'method' | 'body'>,
  ): Promise<HttpResponse<T>> {
    return this.request<T>({ ...options, url, method: 'PATCH', body });
  }

  async delete<T = unknown>(
    url: string,
    options?: Omit<HttpRequestOptions, 'url' | 'method'>,
  ): Promise<HttpResponse<T>> {
    return this.request<T>({ ...options, url, method: 'DELETE' });
  }

  async request<T = unknown>(options: HttpRequestOptions): Promise<HttpResponse<T>> {
    const method = options.method ?? 'GET';
    const serviceName = options.serviceName ? `[${options.serviceName}] ` : '';
    const timeoutMs = Number(options.timeoutMs ?? HttpClientService.DEFAULT_TIMEOUT_MS);
    const isIdempotent = method === 'GET' || method === 'HEAD';
    const maxRetries = Number(options.maxRetries ?? (isIdempotent ? 3 : 1));
    const initialDelayMs = Number(
      options.initialDelayMs ?? HttpClientService.DEFAULT_INITIAL_DELAY_MS,
    );
    const maxDelayMs = Number(options.maxDelayMs ?? HttpClientService.DEFAULT_MAX_DELAY_MS);
    const responseType = options.responseType ?? 'json';

    // 1. Resolve URL with query parameters & guard against SSRF (including DNS resolution)
    const allowPrivateNetwork = options.allowPrivateNetwork === true;
    const targetUrl = this.buildUrl(options.url, options.params);
    await assertSafeOutboundUrlWithDns(targetUrl, allowPrivateNetwork);
    const redactedUrl = DataRedactor.redactUrl(targetUrl);

    // 2. Resolve headers & inject traceId
    const resolvedHeaders = { ...(options.headers ?? {}) };
    const traceId = RequestContext.getTraceId();
    if (traceId && !resolvedHeaders['x-trace-id']) {
      resolvedHeaders['x-trace-id'] = traceId;
    }

    // 3. Serialize body
    let serializedBody: string | FormData | URLSearchParams | Buffer | undefined = undefined;
    if (options.body !== undefined && options.body !== null) {
      if (
        typeof options.body === 'string' ||
        options.body instanceof URLSearchParams ||
        options.body instanceof Buffer
      ) {
        serializedBody = options.body;
      } else {
        serializedBody = JSON.stringify(options.body);
        if (!resolvedHeaders['Content-Type'] && !resolvedHeaders['content-type']) {
          resolvedHeaders['Content-Type'] = 'application/json';
        }
      }
    }

    // 4. Pre-flight log
    const bodyLog = ['Gemini', 'OpenAI'].includes(options.serviceName ?? '')
      ? ''
      : this.formatBodyForLog(options.body);
    this.logger.log(`--> ${serviceName}${method} ${redactedUrl}${bodyLog}`);

    const startOverallMs = Date.now();
    let attempt = 0;

    while (attempt <= maxRetries) {
      const attemptStartMs = Date.now();

      try {
        const response = await this.executeWithSafeRedirects(
          targetUrl,
          method,
          resolvedHeaders,
          serializedBody,
          timeoutMs,
          allowPrivateNetwork,
        );

        const durationMs = Date.now() - attemptStartMs;

        if (response.ok) {
          const data = (await this.extractData<T>(response, responseType)) as T;
          this.logger.log(
            `<-- ${serviceName}${method} ${redactedUrl} ${response.status} +${durationMs}ms`,
          );
          return {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
            data,
            durationMs,
            attempts: attempt + 1,
          };
        }

        // Response is NOT ok (HTTP 4xx or 5xx)
        let rawErrorText = '';
        if (typeof response.text === 'function') {
          try {
            rawErrorText = await response.text();
          } catch {
            rawErrorText = response.statusText || '';
          }
        } else {
          rawErrorText = response.statusText || '';
        }

        const sanitizedErrorText = DataRedactor.redactString(rawErrorText);
        const isRetryable = this.isRetryableResponse(
          response.status,
          options,
          attempt,
          maxRetries,
          response,
          sanitizedErrorText,
        );

        if (isRetryable && attempt < maxRetries) {
          const delayMs = this.calculateBackoff(attempt, initialDelayMs, maxDelayMs, response);
          this.logger.warn(
            `<-- ${serviceName}${method} ${redactedUrl} ${response.status} failed: ${sanitizedErrorText.slice(0, 160)}. Retrying in ${Math.round(delayMs)}ms (attempt ${attempt + 1}/${maxRetries})...`,
          );
          await this.sleep(delayMs);
          attempt++;
          continue;
        }

        this.logger.error(
          `<-- ${serviceName}${method} ${redactedUrl} ${response.status} +${durationMs}ms: ${sanitizedErrorText.slice(0, 300)}`,
        );

        throw new HttpClientError(
          `${serviceName || 'HTTP'} request failed with status ${response.status}: ${sanitizedErrorText}`,
          response.status,
          response.statusText,
          sanitizedErrorText,
          redactedUrl,
        );
      } catch (err) {
        if (err instanceof HttpClientError || err instanceof SsrfPolicyError) {
          throw err;
        }

        const _durationMs = Date.now() - attemptStartMs;
        const errMsg = err instanceof Error ? err.message : String(err);
        const sanitizedErrMsg = DataRedactor.redactString(errMsg);

        const isRetryable = this.isRetryableError(err, options, attempt, maxRetries);

        if (isRetryable && attempt < maxRetries) {
          const delayMs = this.calculateBackoff(attempt, initialDelayMs, maxDelayMs);
          this.logger.warn(
            `<-- ${serviceName}${method} ${redactedUrl} Network error: ${sanitizedErrMsg}. Retrying in ${Math.round(delayMs)}ms (attempt ${attempt + 1}/${maxRetries})...`,
          );
          await this.sleep(delayMs);
          attempt++;
          continue;
        }

        this.logger.error(
          `<-- ${serviceName}${method} ${redactedUrl} failed permanently after +${Date.now() - startOverallMs}ms: ${sanitizedErrMsg}`,
        );

        throw new HttpClientError(
          `${serviceName || 'HTTP'} request failed: ${sanitizedErrMsg}`,
          0,
          'NetworkError',
          undefined,
          redactedUrl,
        );
      }
    }

    throw new HttpClientError(
      `${serviceName || 'HTTP'} request exceeded maximum retry attempts (${maxRetries})`,
      0,
      'MaxRetriesExceeded',
      undefined,
      redactedUrl,
    );
  }

  private async executeWithSafeRedirects(
    initialUrl: string,
    initialMethod: string,
    initialHeaders: Record<string, string>,
    initialBody: string | FormData | URLSearchParams | Buffer | undefined,
    timeoutMs: number,
    allowPrivateNetwork: boolean,
  ): Promise<Response> {
    const MAX_REDIRECTS = 3;
    let currentUrl = initialUrl;
    let currentMethod = initialMethod;
    let currentHeaders = { ...initialHeaders };
    let currentBody = initialBody;

    for (let redirectHop = 0; redirectHop <= MAX_REDIRECTS; redirectHop++) {
      const response = await fetch(currentUrl, {
        method: currentMethod,
        headers: currentHeaders,
        body: currentBody as BodyInit,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });

      const location =
        response.status >= 300 && response.status < 400
          ? response.headers?.get?.('location')
          : null;
      if (!location) {
        return response;
      }

      if (redirectHop === MAX_REDIRECTS) {
        throw new HttpClientError(
          `HTTP request exceeded maximum redirects (${MAX_REDIRECTS})`,
          response.status,
          response.statusText,
          undefined,
          DataRedactor.redactUrl(currentUrl),
        );
      }

      const nextUrl = new URL(location, currentUrl).toString();
      await assertSafeOutboundUrlWithDns(nextUrl, allowPrivateNetwork);

      const prevOrigin = new URL(currentUrl).origin;
      const nextOrigin = new URL(nextUrl).origin;
      if (prevOrigin !== nextOrigin) {
        currentHeaders = this.stripCrossOriginAuthHeaders(currentHeaders);
      }

      if (response.status === 301 || response.status === 302 || response.status === 303) {
        if (currentMethod !== 'GET' && currentMethod !== 'HEAD') {
          currentMethod = 'GET';
          currentBody = undefined;
        }
      }

      currentUrl = nextUrl;
    }

    throw new HttpClientError(
      'HTTP request exceeded maximum redirects',
      0,
      'TooManyRedirects',
      undefined,
      DataRedactor.redactUrl(currentUrl),
    );
  }

  private stripCrossOriginAuthHeaders(headers: Record<string, string>): Record<string, string> {
    const sensitive = new Set(['authorization', 'x-api-key', 'x-goog-api-key', 'cookie']);
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
      if (!sensitive.has(k.toLowerCase())) {
        cleaned[k] = v;
      }
    }
    return cleaned;
  }

  private buildUrl(
    baseUrl: string,
    params?: Record<string, string | number | boolean | undefined | null>,
  ): string {
    if (!params || Object.keys(params).length === 0) {
      return baseUrl;
    }

    try {
      const url = new URL(baseUrl);
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          url.searchParams.set(key, String(value));
        }
      }
      return url.toString();
    } catch {
      // Relative URL or unparseable with URL constructor
      const queryPairs: string[] = [];
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
          queryPairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
        }
      }
      const separator = baseUrl.includes('?') ? '&' : '?';
      return queryPairs.length > 0 ? `${baseUrl}${separator}${queryPairs.join('&')}` : baseUrl;
    }
  }

  private isRetryableResponse(
    status: number,
    options: HttpRequestOptions,
    attempt: number,
    maxRetries: number,
    response?: Response,
    errorText?: string,
  ): boolean {
    if (attempt >= maxRetries) {
      return false;
    }

    if (options.retryCondition) {
      return options.retryCondition(errorText ? new Error(errorText) : null, attempt, response);
    }

    // Daily quota exhaustion (429 with Quota exceeded / RESOURCE_EXHAUSTED) is not retryable in short HTTP window
    if (
      status === 429 &&
      errorText &&
      /quota exceeded|exceeded your current quota|RESOURCE_EXHAUSTED/i.test(errorText)
    ) {
      return false;
    }

    // Rate limited (429) or Server Errors (500, 502, 503, 504)
    if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
      return true;
    }

    return false;
  }

  private isRetryableError(
    err: unknown,
    options: HttpRequestOptions,
    attempt: number,
    maxRetries: number,
  ): boolean {
    if (attempt >= maxRetries) {
      return false;
    }

    if (options.retryCondition) {
      return options.retryCondition(err, attempt);
    }

    // Typical network disconnects / timeouts are retryable
    return true;
  }

  private calculateBackoff(
    attempt: number,
    initialDelayMs: number,
    maxDelayMs: number,
    response?: Response,
  ): number {
    // Check for HTTP 429 Retry-After header
    if (response && response.headers) {
      const retryAfter = response.headers.get('Retry-After');
      if (retryAfter) {
        const seconds = parseInt(retryAfter, 10);
        if (!isNaN(seconds) && seconds > 0) {
          return Math.min(seconds * 1000, maxDelayMs);
        }
      }
    }

    // Exponential backoff with full jitter: delay = min(maxDelay, initial * 2^attempt) * (0.5 + 0.5 * rand())
    const exponential = Math.min(maxDelayMs, initialDelayMs * Math.pow(2, attempt));
    const jitter = 0.5 + 0.5 * Math.random();
    return Math.round(exponential * jitter);
  }

  private async extractData<T>(
    response: Response,
    type: 'json' | 'text' | 'buffer',
  ): Promise<T | string | Buffer> {
    if (type === 'text') {
      return response.text();
    }
    if (type === 'buffer') {
      const arrayBuf = await response.arrayBuffer();
      return Buffer.from(arrayBuf);
    }

    // Default 'json': read stream once as text, then parse
    if (typeof response.text === 'function') {
      const text = await response.text();
      if (!text || text.trim() === '') {
        return {} as T;
      }
      try {
        return JSON.parse(text) as T;
      } catch {
        return text as unknown as T;
      }
    }

    if (typeof response.json === 'function') {
      try {
        return (await response.json()) as T;
      } catch {
        return {} as T;
      }
    }

    return {} as T;
  }

  private formatBodyForLog(body: unknown): string {
    if (body === undefined || body === null) {
      return '';
    }

    if (typeof body === 'string') {
      const sanitized = DataRedactor.redactString(body);
      const capped =
        sanitized.length > 256 ? `${sanitized.slice(0, 256)}... [truncated]` : sanitized;
      return ` | Body: ${capped}`;
    }

    if (typeof body === 'object') {
      const sanitized = DataRedactor.redact(body);
      const serialized = JSON.stringify(sanitized);
      const capped =
        serialized.length > 512 ? `${serialized.slice(0, 512)}... [truncated]` : serialized;
      return ` | Body: ${capped}`;
    }

    return '';
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
