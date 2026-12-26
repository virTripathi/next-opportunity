export interface GroundingAuditResult {
  groundedClaims: string[];
  unverifiedClaims: string[];
  groundingRate: number;
}

const QUANTIFIED_CLAIM_REGEX =
  /(?:(?:EUR|INR|USD|GBP|€|₹|\$|£)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|m|b|lpa|cr)\+?)?|\d[\d,]*(?:\.\d+)?\s*(?:\+|%|M\+|K\+|B\+|x|teams?|users?|accounts?|apis?|tools?|employees?|applications?|modules?|story\s+points?|years?|yrs?))/gi;

const URL_REGEX = /https?:\/\/[^\s|,)<>]+/gi;

function normalizeClaimToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/€/g, 'eur ')
    .replace(/₹/g, 'inr ')
    .replace(/\s+/g, ' ')
    .replace(/,/g, '')
    .replace(/\/+$/, '');
}

/**
 * Extracts concrete numeric/currency/scale claims and URLs from generated text.
 */
export function extractVerifiableClaims(text: string): string[] {
  const seen = new Set<string>();
  const claims: string[] = [];

  for (const regex of [QUANTIFIED_CLAIM_REGEX, URL_REGEX]) {
    regex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const display = match[0].trim().replace(/[.,;]+$/, '');
      const key = normalizeClaimToken(display);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      claims.push(display);
    }
  }

  return claims;
}

/**
 * Audits generated resume or cover letter claims against canonical source CV/profile text.
 * Checks numeric/currency values and URLs strictly so drift (e.g. "4 teams" -> "5 teams") surfaces immediately.
 */
export function auditTailoredClaims(
  generatedText: string,
  sourceText: string,
): GroundingAuditResult {
  const claims = extractVerifiableClaims(generatedText);
  if (claims.length === 0) {
    return { groundedClaims: [], unverifiedClaims: [], groundingRate: 1.0 };
  }

  const normalizedSource = normalizeClaimToken(sourceText);
  const wordNumbers: Record<string, string> = {
    one: '1',
    two: '2',
    three: '3',
    four: '4',
    five: '5',
    six: '6',
    seven: '7',
    eight: '8',
    nine: '9',
    ten: '10',
  };
  const sourceWithDigits = normalizedSource.replace(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,
    (m) => wordNumbers[m] ?? m,
  );

  const groundedClaims: string[] = [];
  const unverifiedClaims: string[] = [];

  for (const claim of claims) {
    const key = normalizeClaimToken(claim);
    const isUrl = key.startsWith('http://') || key.startsWith('https://');
    if (isUrl) {
      if (normalizedSource.includes(key)) {
        groundedClaims.push(claim);
      } else {
        unverifiedClaims.push(claim);
      }
      continue;
    }

    const coreDigits = key.replace(/^(eur|inr|usd|gbp|\$|£)\s*/, '').trim();
    const matchedExact = normalizedSource.includes(key) || sourceWithDigits.includes(key);
    // Allow "EUR 100000" to match normalized "eur 100000" and "4 years" to match "nearly 4 years"
    const matchedCore =
      !matchedExact &&
      coreDigits.length >= 2 &&
      !/^\d+$/.test(coreDigits) &&
      sourceWithDigits.includes(coreDigits);

    if (matchedExact || matchedCore) {
      groundedClaims.push(claim);
    } else {
      unverifiedClaims.push(claim);
    }
  }

  const groundingRate = Number((groundedClaims.length / claims.length).toFixed(3));
  return { groundedClaims, unverifiedClaims, groundingRate };
}
