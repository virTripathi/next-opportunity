/**
 * DataRedactor — high-performance, zero-dependency sensitive data sanitization engine.
 *
 * Capabilities:
 * 1. Deep recursive object sanitization with circular reference detection.
 * 2. Key-based masking for credentials, secrets, tokens, and encryption payloads.
 * 3. Pattern-based regex masking for JWTs, Bearer authorization tokens, API keys,
 *    and URL query parameters.
 * 4. Header sanitization for outbound HTTP requests and inbound server logs.
 */

export class DataRedactor {
  private static readonly REDACTED_PLACEHOLDER = '[REDACTED]';
  private static readonly REDACTED_JWT_PLACEHOLDER = '[REDACTED_JWT]';
  private static readonly REDACTED_KEY_PLACEHOLDER = '[REDACTED_KEY]';
  private static readonly REDACTED_WEBHOOK_PLACEHOLDER = '[REDACTED_WEBHOOK]';

  /**
   * Field names (case-insensitive) whose values should always be completely redacted.
   */
  private static readonly SENSITIVE_KEYS = new Set([
    'binding',
    'password',
    'passwordhash',
    'password_hash',
    'pass',
    'pwd',
    'token',
    'accesstoken',
    'access_token',
    'refreshtoken',
    'refresh_token',
    'tokenhash',
    'token_hash',
    'idtoken',
    'id_token',
    'authorization',
    'cookie',
    'setcookie',
    'xextensionkey',
    'xswitchkey',
    'xapikey',
    'xcsrftoken',
    'csrftoken',
    'secret',
    'clientsecret',
    'client_secret',
    'apikey',
    'api_key',
    'key',
    'gemini_api_key',
    'credentials',
    'credentialsencrypted',
    'credentials_encrypted',
    'encryptionkey',
    'encryption_key',
    'privatekey',
    'private_key',
    'secretkey',
    'secret_key',
    'sessionid',
    'session_id',
    'signature',
    'code',
    'state',
    'handoff',
    'eeoencrypted',
    'eeopreferences',
    'xgoogapikey',
    'x_goog_api_key',
    'x-goog-api-key',
    'xbyokcredentials',
    'x_byok_credentials',
    'x-byok-credentials',
    'byokcredentials',
    'openaikey',
    'openai_api_key',
    'anthropickey',
    'anthropic_api_key',
  ]);

  /**
   * Regex matching JWT tokens (header.payload.signature)
   */
  private static readonly JWT_REGEX =
    /\beyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]+\b/g;

  /**
   * Regex matching Bearer authentication headers or substrings
   */
  private static readonly BEARER_REGEX = /Bearer\s+[A-Za-z0-9_\-\.~+/]+=*/gi;

  /**
   * Regex matching Google API keys (typically starting with AIza)
   */
  private static readonly GOOGLE_API_KEY_REGEX = /\bAIza[0-9A-Za-z-_]{35}\b/g;

  /**
   * Regex matching OpenAI / Anthropic API keys (sk-..., sk-proj-..., sk-ant-...)
   */
  private static readonly SK_API_KEY_REGEX = /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g;

  /**
   * Regex matching Slack incoming webhook URLs containing embedded workspace secrets
   */
  private static readonly SLACK_WEBHOOK_REGEX =
    /https:\/\/hooks\.slack\.com\/services\/[^\s"'`<>]+/gi;

  /**
   * Regex matching sensitive URL query parameters (?key=... or &token=...)
   */
  private static readonly QUERY_PARAM_REGEX =
    /([?&](?:key|apiKey|api_key|token|access_token|refreshToken|refresh_token|secret|client_secret|password|code|state|handoff)=)[^&#\s]+/gi;

  /**
   * Sanitize an arbitrary value (object, array, string, Error, primitive).
   */
  static redact<T>(value: T): T {
    if (value === null || value === undefined) {
      return value;
    }

    if (typeof value === 'string') {
      return this.redactString(value) as unknown as T;
    }

    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'symbol') {
      return value;
    }

    if (value instanceof Error) {
      const clonedError = new Error(this.redactString(value.message));
      clonedError.name = value.name;
      if (value.stack) {
        clonedError.stack = this.redactString(value.stack);
      }
      return clonedError as unknown as T;
    }

    return this.redactDeep(value, new WeakSet()) as T;
  }

  /**
   * Redacts sensitive patterns in a plain text string.
   */
  static redactString(text: string): string {
    if (!text || typeof text !== 'string') {
      return text;
    }

    return text
      .replace(this.SLACK_WEBHOOK_REGEX, this.REDACTED_WEBHOOK_PLACEHOLDER)
      .replace(this.GOOGLE_API_KEY_REGEX, this.REDACTED_KEY_PLACEHOLDER)
      .replace(this.SK_API_KEY_REGEX, this.REDACTED_KEY_PLACEHOLDER)
      .replace(this.JWT_REGEX, this.REDACTED_JWT_PLACEHOLDER)
      .replace(this.BEARER_REGEX, 'Bearer [REDACTED_TOKEN]')
      .replace(this.QUERY_PARAM_REGEX, '$1[REDACTED]');
  }

  /**
   * Redacts sensitive URL query parameters and paths.
   */
  static redactUrl(url: string): string {
    if (!url || typeof url !== 'string') {
      return url;
    }

    try {
      // Use URL parser if it has a protocol, otherwise regex
      const parsed = new URL(url);
      for (const key of Array.from(parsed.searchParams.keys())) {
        if (this.isSensitiveKey(key)) {
          parsed.searchParams.set(key, this.REDACTED_PLACEHOLDER);
        }
      }
      return this.redactString(parsed.toString());
    } catch {
      return this.redactString(url);
    }
  }

  /**
   * Redacts sensitive headers (e.g. authorization, cookie, x-api-key).
   */
  static redactHeaders(headers: Record<string, unknown> | Headers): Record<string, string> {
    const result: Record<string, string> = {};

    if (!headers) {
      return result;
    }

    if (typeof (headers as Headers).forEach === 'function') {
      (headers as Headers).forEach((value, key) => {
        result[key] = this.isSensitiveKey(key)
          ? this.REDACTED_PLACEHOLDER
          : this.redactString(value);
      });
      return result;
    }

    for (const [key, value] of Object.entries(headers)) {
      if (this.isSensitiveKey(key)) {
        result[key] = this.REDACTED_PLACEHOLDER;
      } else {
        result[key] = this.redactString(typeof value === 'string' ? value : String(value));
      }
    }

    return result;
  }

  /**
   * Deep recursive cloning and key redaction.
   */
  private static redactDeep(obj: unknown, visited: WeakSet<object>): unknown {
    if (obj === null || obj === undefined) {
      return obj;
    }

    if (typeof obj !== 'object') {
      return typeof obj === 'string' ? this.redactString(obj) : obj;
    }

    // Handle circular structures
    if (visited.has(obj)) {
      return '[Circular Reference]';
    }
    visited.add(obj);

    // Handle Buffer
    if (Buffer.isBuffer(obj)) {
      return `[Buffer: ${obj.length} bytes]`;
    }

    // Handle Date
    if (obj instanceof Date) {
      return new Date(obj.getTime());
    }

    // Handle RegExp
    if (obj instanceof RegExp) {
      return obj;
    }

    // Handle Array
    if (Array.isArray(obj)) {
      return obj.map((item) => this.redactDeep(item, visited));
    }

    // Handle Map
    if (obj instanceof Map) {
      const copy = new Map();
      obj.forEach((val, key) => {
        const sanitizedKey = typeof key === 'string' ? this.redactString(key) : key;
        const sanitizedVal =
          typeof key === 'string' && this.isSensitiveKey(key)
            ? this.REDACTED_PLACEHOLDER
            : this.redactDeep(val, visited);
        copy.set(sanitizedKey, sanitizedVal);
      });
      return copy;
    }

    // Handle Set
    if (obj instanceof Set) {
      const copy = new Set();
      obj.forEach((val) => copy.add(this.redactDeep(val, visited)));
      return copy;
    }

    // Handle Plain Object
    const result: Record<string, unknown> = {};
    const record = obj as Record<string, unknown>;

    for (const key of Object.keys(record)) {
      const val = record[key];
      if (this.isSensitiveKey(key)) {
        result[key] = this.REDACTED_PLACEHOLDER;
      } else {
        result[key] = this.redactDeep(val, visited);
      }
    }

    return result;
  }

  /**
   * Checks whether a field name matches sensitive key definitions.
   */
  static isSensitiveKey(key: string): boolean {
    if (!key || typeof key !== 'string') {
      return false;
    }
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    return this.SENSITIVE_KEYS.has(normalized);
  }
}
