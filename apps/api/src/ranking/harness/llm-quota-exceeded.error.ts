/**
 * Metadata for a detected LLM quota exhaustion event.
 */
export interface QuotaResetInfo {
  resetAt: Date;
  retryAfterMs: number;
}

/**
 * LlmQuotaExceededError — thrown when an LLM provider's daily or tiered quota limit is reached.
 *
 * Guarantees:
 * - Carries provider and model context for multi-model fallback selection.
 * - Carries reset timestamp and remaining milliseconds until quota replenishment.
 */
export class LlmQuotaExceededError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly model: string,
    public readonly resetAt: Date,
    public readonly retryAfterMs: number,
  ) {
    super(message);
    this.name = 'LlmQuotaExceededError';
  }
}

/**
 * Parses duration strings like "15h10m7.541237819s", "15h", "10m", "45s" into milliseconds.
 */
export function parseRetryDurationToMs(durationStr: string): number | null {
  const hoursMatch = durationStr.match(/(\d+(?:\.\d+)?)\s*h/i);
  const minutesMatch = durationStr.match(/(\d+(?:\.\d+)?)\s*m(?!s)/i);
  const secondsMatch = durationStr.match(/(\d+(?:\.\d+)?)\s*s/i);

  let totalMs = 0;
  let matched = false;

  if (hoursMatch) {
    totalMs += parseFloat(hoursMatch[1]) * 3600 * 1000;
    matched = true;
  }
  if (minutesMatch) {
    totalMs += parseFloat(minutesMatch[1]) * 60 * 1000;
    matched = true;
  }
  if (secondsMatch) {
    totalMs += parseFloat(secondsMatch[1]) * 1000;
    matched = true;
  }

  return matched ? Math.round(totalMs) : null;
}

/**
 * Returns the next UTC midnight timestamp as fallback when an exact retry duration is omitted.
 */
export function getNextUtcMidnight(): Date {
  const next = new Date();
  next.setUTCHours(24, 0, 0, 0);
  return next;
}

/**
 * Checks if an error string or HTTP body matches LLM daily/tiered quota exhaustion.
 *
 * Recognizes:
 * - Gemini: "Quota exceeded for metric", "RESOURCE_EXHAUSTED", "limit exceeded on Free Tier", "Please retry in X"
 * - Generic/OpenAI/Anthropic: "quota_exceeded", "exceeded your current quota", "rate_limit_exceeded" + "per day"
 */
export function parseQuotaExceeded(errorText: string): QuotaResetInfo | null {
  const isQuota =
    /quota exceeded/i.test(errorText) ||
    /exceeded your current quota/i.test(errorText) ||
    /RESOURCE_EXHAUSTED/i.test(errorText) ||
    (/rate_limit_exceeded/i.test(errorText) && /per day/i.test(errorText));

  if (!isQuota) {
    return null;
  }

  // Look for "Please retry in <duration>" (standard Gemini format)
  const retryInMatch = errorText.match(/Please retry in\s+([0-9a-zA-Z\.]+)/i);
  if (retryInMatch && retryInMatch[1]) {
    const ms = parseRetryDurationToMs(retryInMatch[1]);
    if (ms !== null && ms > 0) {
      return {
        retryAfterMs: ms,
        resetAt: new Date(Date.now() + ms),
      };
    }
  }

  // Fallback to next UTC midnight
  const resetAt = getNextUtcMidnight();
  const retryAfterMs = Math.max(1000, resetAt.getTime() - Date.now());
  return {
    resetAt,
    retryAfterMs,
  };
}
