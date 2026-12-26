import type { SalaryPeriod } from '@runglane/shared-types';

const COUNTRY_NAME_TO_ISO: Record<string, string> = {
  india: 'IN',
  in: 'IN',
  'united states': 'US',
  'united states of america': 'US',
  usa: 'US',
  us: 'US',
  'united kingdom': 'GB',
  uk: 'GB',
  'great britain': 'GB',
  england: 'GB',
  canada: 'CA',
  ca: 'CA',
  germany: 'DE',
  deutschland: 'DE',
  de: 'DE',
  singapore: 'SG',
  sg: 'SG',
  australia: 'AU',
  au: 'AU',
  netherlands: 'NL',
  nl: 'NL',
  france: 'FR',
  fr: 'FR',
  uae: 'AE',
  'united arab emirates': 'AE',
};

const KNOWN_CITY_COUNTRY: Record<string, string> = {
  bengaluru: 'IN',
  bangalore: 'IN',
  mumbai: 'IN',
  delhi: 'IN',
  'new delhi': 'IN',
  gurgaon: 'IN',
  gurugram: 'IN',
  noida: 'IN',
  hyderabad: 'IN',
  pune: 'IN',
  chennai: 'IN',
  london: 'GB',
  berlin: 'DE',
  munich: 'DE',
  singapore: 'SG',
  'san francisco': 'US',
  'new york': 'US',
  seattle: 'US',
  austin: 'US',
  toronto: 'CA',
  sydney: 'AU',
  amsterdam: 'NL',
  dubai: 'AE',
};

export function splitCandidateFullName(fullName?: string | null): {
  firstName: string;
  middleName: string | null;
  lastName: string;
} {
  const cleaned = (fullName || '').trim();
  if (!cleaned || cleaned === 'Candidate') {
    return { firstName: '', middleName: null, lastName: '' };
  }
  const parts = cleaned.split(/\s+/);
  if (parts.length === 1) {
    return { firstName: parts[0], middleName: null, lastName: '' };
  }
  if (parts.length === 2) {
    return { firstName: parts[0], middleName: null, lastName: parts[1] };
  }
  return {
    firstName: parts[0],
    middleName: parts.slice(1, -1).join(' '),
    lastName: parts[parts.length - 1],
  };
}

export function normalizeCountryToIso(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return undefined;
  if (COUNTRY_NAME_TO_ISO[cleaned]) return COUNTRY_NAME_TO_ISO[cleaned];
  if (/^[a-z]{2}$/.test(cleaned)) return cleaned.toUpperCase();
  return undefined;
}

const PROSE_LOCATION_PATTERN =
  /\b(experienced|systems?|platforms?|developer|engineer|building|operating|proficient|years?|stack|backend|frontend|fullstack|full-stack|scalable|distributed|architect|microservices?|workflows?|apis?|node\.?js|nestjs|laravel|php|react|typescript|javascript|python|mysql|postgres(?:ql)?|redis|aws|docker|kubernetes)\b/i;

export function isPlausibleCityName(raw?: string | null): boolean {
  const value = (raw || '').trim();
  if (!value || value.length > 40) return false;
  if (/[\d/@#;!?:\n]|\.\s/.test(value)) return false;
  if (value.split(/\s+/).length > 4) return false;
  if (PROSE_LOCATION_PATTERN.test(value)) return false;
  return true;
}

export function parseLocationCityAndCountry(rawLocation?: string | null): {
  city?: string;
  countryCode?: string;
} {
  const cleaned = (rawLocation || '')
    .replace(/\(.*?\)/g, '')
    .replace(/^(?:location|address|based\s+in|city)\s*:\s*/i, '')
    .trim();
  if (
    !cleaned ||
    cleaned.length > 80 ||
    /^(remote|anywhere|global|worldwide|hybrid|onsite)$/i.test(cleaned) ||
    /[#@!?;:\n]|https?:\/\/|\.\s/i.test(cleaned)
  ) {
    return {};
  }

  const segments = cleaned
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return {};

  let countryCode: string | undefined;
  let city: string | undefined;

  if (segments.length >= 2) {
    const first = segments[0];
    const last = segments[segments.length - 1];
    const candidateCity = isPlausibleCityName(first) ? first : undefined;
    const explicitCountry = COUNTRY_NAME_TO_ISO[last.toLowerCase()];
    const knownCityCountry = candidateCity
      ? KNOWN_CITY_COUNTRY[candidateCity.toLowerCase()]
      : undefined;
    const hasRegionCode = /^[A-Z]{2}$/.test(last);
    countryCode =
      explicitCountry ||
      knownCityCountry ||
      (hasRegionCode ? normalizeCountryToIso(last) : undefined);
    // Require a recognized country/city or 2-letter region code so arbitrary comma-separated prose is never saved as city.
    if (candidateCity && (countryCode || hasRegionCode)) {
      city = candidateCity;
    }
  } else {
    const single = segments[0];
    const singleCountry = normalizeCountryToIso(single);
    if (singleCountry) {
      countryCode = singleCountry;
    } else if (isPlausibleCityName(single) && single.split(/\s+/).length <= 3) {
      city = single;
      countryCode = KNOWN_CITY_COUNTRY[single.toLowerCase()];
    }
  }

  if (city && !countryCode) {
    countryCode = KNOWN_CITY_COUNTRY[city.toLowerCase()];
  }

  return { city, countryCode };
}

export function parseCompensationSummary(rawComp?: string | null): {
  min?: number;
  max?: number;
  currency?: string;
  period?: SalaryPeriod;
} {
  const raw = (rawComp || '').trim();
  if (!raw) return {};

  let currency: string | undefined;
  if (/₹|\binr\b|\blpa\b/i.test(raw)) currency = 'INR';
  else if (/€|\beur\b/i.test(raw)) currency = 'EUR';
  else if (/£|\bgbp\b/i.test(raw)) currency = 'GBP';
  else if (/\bsgd\b|s\$/i.test(raw)) currency = 'SGD';
  else if (/\bcad\b|c\$/i.test(raw)) currency = 'CAD';
  else if (/\baud\b|a\$/i.test(raw)) currency = 'AUD';
  else if (/\$|\busd\b/i.test(raw)) currency = 'USD';

  let period: SalaryPeriod | undefined;
  if (/per\s*month|monthly|\/\s*mo/i.test(raw)) period = 'monthly';
  else if (/per\s*hour|hourly|\/\s*hr/i.test(raw)) period = 'hourly';
  else if (/per\s*year|per\s*annum|annual|yearly|\bctc\b|\blpa\b/i.test(raw)) period = 'annual';

  const numbers: number[] = [];
  const tokenRegex = /((?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?)\s*(lpa|lakhs?|cr|[klm])?/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(raw)) !== null) {
    const base = parseFloat(m[1].replace(/,/g, ''));
    if (Number.isNaN(base) || base <= 0) continue;
    const suffix = (m[2] || '').toLowerCase();
    let value = base;
    if (suffix === 'k') value = base * 1000;
    else if (suffix === 'm') value = base * 1000000;
    else if (suffix === 'l' || suffix === 'lpa' || suffix.startsWith('lakh')) value = base * 100000;
    else if (suffix === 'cr') value = base * 10000000;

    numbers.push(Math.round(value));
  }

  if (numbers.length === 0) {
    return { currency, period };
  }

  const min = numbers[0];
  const max = numbers.length > 1 ? Math.max(...numbers) : numbers[0];
  return {
    min,
    max,
    currency,
    period: period ?? (max > 50000 ? 'annual' : undefined),
  };
}

export function normalizeQuestionKey(questionText: string): string {
  return (questionText || '')
    .toLowerCase()
    .replace(/\([^)]*pick the most relevant[^)]*\)/gi, ' ')
    .replace(/[?!.:*]+$/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

export function sanitizeCvTextForLlm(rawText?: string | null): string {
  if (!rawText) return '';
  return rawText
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?){2,4}\d{3,5}/g, '[REDACTED_PHONE]')
    .slice(0, 10000);
}
