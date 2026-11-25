import {
  parseRetryDurationToMs,
  parseQuotaExceeded,
  getNextUtcMidnight,
  LlmQuotaExceededError,
} from './llm-quota-exceeded.error';

describe('LlmQuotaExceededError & Parser', () => {
  describe('parseRetryDurationToMs', () => {
    it('should parse complex Gemini duration "15h10m7.541237819s"', () => {
      const ms = parseRetryDurationToMs('15h10m7.541237819s');
      expect(ms).not.toBeNull();
      // 15 * 3600 * 1000 + 10 * 60 * 1000 + 7541 = 54000000 + 600000 + 7541 = 54607541
      expect(ms).toBe(54607541);
    });

    it('should parse hours only "2h"', () => {
      expect(parseRetryDurationToMs('2h')).toBe(2 * 3600 * 1000);
    });

    it('should parse minutes only "30m"', () => {
      expect(parseRetryDurationToMs('30m')).toBe(30 * 60 * 1000);
    });

    it('should parse seconds only "45.5s"', () => {
      expect(parseRetryDurationToMs('45.5s')).toBe(45500);
    });

    it('should return null for invalid duration strings', () => {
      expect(parseRetryDurationToMs('invalid')).toBeNull();
      expect(parseRetryDurationToMs('')).toBeNull();
    });
  });

  describe('parseQuotaExceeded', () => {
    it('should correctly parse real Gemini Free Tier quota exceeded error message', () => {
      const realGeminiLog =
        '<-- [Gemini] Request failed: Gemini request failed (429): You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/rate-limit. \n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, model: gemini-3.5-flash-lite, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 15h10m7.541237819s.';

      const before = Date.now();
      const result = parseQuotaExceeded(realGeminiLog);
      const after = Date.now();

      expect(result).not.toBeNull();
      expect(result?.retryAfterMs).toBe(54607541);
      expect(result?.resetAt.getTime()).toBeGreaterThanOrEqual(before + 54607541);
      expect(result?.resetAt.getTime()).toBeLessThanOrEqual(after + 54607541);
    });

    it('should detect RESOURCE_EXHAUSTED and fallback to UTC midnight when retry duration omitted', () => {
      const genericMsg = 'Google API error: RESOURCE_EXHAUSTED: Quota exceeded for project 12345';
      const result = parseQuotaExceeded(genericMsg);

      expect(result).not.toBeNull();
      expect(result?.resetAt.getUTCHours()).toBe(0);
      expect(result?.resetAt.getUTCMinutes()).toBe(0);
      expect(result?.resetAt.getUTCSeconds()).toBe(0);
      expect(result?.retryAfterMs).toBeGreaterThan(0);
    });

    it('should return null for non-quota errors (e.g. 400 Bad Request, 500 Internal Error)', () => {
      expect(parseQuotaExceeded('400 Bad Request: Invalid JSON argument')).toBeNull();
      expect(parseQuotaExceeded('500 Internal Server Error')).toBeNull();
      expect(parseQuotaExceeded('Network connection timeout')).toBeNull();
    });
  });

  describe('LlmQuotaExceededError instance', () => {
    it('should store provider, model, resetAt, and retryAfterMs', () => {
      const reset = new Date(Date.now() + 60000);
      const err = new LlmQuotaExceededError(
        'Quota reached',
        'gemini',
        'gemini-3.5-flash-lite',
        reset,
        60000,
      );

      expect(err.name).toBe('LlmQuotaExceededError');
      expect(err.provider).toBe('gemini');
      expect(err.model).toBe('gemini-3.5-flash-lite');
      expect(err.resetAt).toBe(reset);
      expect(err.retryAfterMs).toBe(60000);
      expect(err.message).toBe('Quota reached');
    });
  });
});
