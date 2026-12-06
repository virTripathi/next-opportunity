import { Seniority, WorkMode } from '@next-opportunity/shared-types';

function decodeHtmlEntitiesOnce(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/gi, (_, hex) => {
      try {
        return String.fromCharCode(parseInt(hex, 16));
      } catch {
        return _;
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCharCode(parseInt(dec, 10));
      } catch {
        return _;
      }
    })
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…');
}

function unwrapOutlookSafeLinks(text: string): string {
  return text.replace(
    /https?:\/\/[a-z0-9.-]*safelinks\.protection\.outlook\.com\/\?[^\s"'<>]*url=([^&\s"'<>]+)[^\s"'<>]*/gi,
    (fullMatch, encodedUrl: string) => {
      try {
        const decoded = decodeURIComponent(encodedUrl);
        return /^https?:\/\//i.test(decoded) ? decoded : fullMatch;
      } catch {
        return fullMatch;
      }
    },
  );
}

/**
 * Converts raw or double-encoded HTML job descriptions into clean, readable plain text/Markdown
 * while preserving paragraph breaks, headings, and list items.
 */
export function stripHtml(input: string | null | undefined): string {
  if (!input) return '';

  // Decode entities up to 2 passes before stripping tags to neutralize double-encoded HTML.
  let text = decodeHtmlEntitiesOnce(decodeHtmlEntitiesOnce(input));

  text = text
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<hr\s*\/?>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<h[1-6][^>]*>/gi, '\n\n## ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|tr|ul|ol|section|article|blockquote)>/gi, '\n\n')
    .replace(/<\/?[^>]+(>|$)/g, ' ');

  // Defensive second entity + tag strip pass in case text contained escaped markup inside attributes
  text = decodeHtmlEntitiesOnce(text).replace(/<\/?[^>]+(>|$)/g, ' ');

  text = unwrapOutlookSafeLinks(text)
    .replace(/[\uF0B7\u2022]/g, '-')
    .replace(/^[\t ]*[-*]\s*[-*]\s+/gm, '- ')
    .replace(/^Find Jobs in .*? on Arbeitnow\s*$/gim, '')
    .replace(/\bFind Jobs in [A-Za-z\s,]+ on Arbeitnow\b/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();

  return text;
}

/**
 * Infers WorkMode from title, location string, explicit remote flag, or job description text.
 */
export function inferWorkMode(
  location: string | null | undefined,
  title: string | null | undefined,
  isRemoteFlag?: boolean,
  description?: string | null,
): WorkMode | null {
  if (isRemoteFlag === true) return 'remote';

  const headerText = `${location ?? ''} ${title ?? ''}`.toLowerCase();
  if (/\b(remote|anywhere|telecommute|distributed|wfh|work from home)\b/i.test(headerText)) {
    return 'remote';
  }
  if (/\b(hybrid|partially remote)\b/i.test(headerText)) {
    return 'hybrid';
  }
  if (/\b(on-site|onsite|in-office)\b/i.test(headerText)) {
    return 'onsite';
  }

  if (description) {
    const cleanDesc = stripHtml(description);
    if (
      /\b(hybrid working|hybrid work|hybrid model|hybrid role|hybrid environment|days in (?:the )?office|days per week in)\b/i.test(
        cleanDesc,
      )
    ) {
      return 'hybrid';
    }
    if (
      /\b(fully remote|100% remote|remote-first|work from anywhere|remote position)\b/i.test(
        cleanDesc,
      )
    ) {
      return 'remote';
    }
    if (/\b(on-site|onsite|in-office only|100% in-office|no remote)\b/i.test(cleanDesc)) {
      return 'onsite';
    }
    if (/\bhybrid\b/i.test(cleanDesc)) {
      return 'hybrid';
    }
  }

  if (description) {
    const cleanDesc = stripHtml(description);
    if (
      /\b(hybrid working|hybrid work|hybrid model|hybrid role|hybrid environment|days in (?:the )?office|days per week in)\b/i.test(
        cleanDesc,
      )
    ) {
      return 'hybrid';
    }
    if (
      /\b(fully remote|100% remote|remote-first|work from anywhere|remote position)\b/i.test(
        cleanDesc,
      )
    ) {
      return 'remote';
    }
    if (/\b(on-site|onsite|in-office only|100% in-office|no remote)\b/i.test(cleanDesc)) {
      return 'onsite';
    }
    if (/\bhybrid\b/i.test(cleanDesc)) {
      return 'hybrid';
    }
  }

  return null;
}

/**
 * Infers Seniority level from job title and cleaned description text.
 */
export function inferSeniority(title: string, description?: string | null): Seniority | null {
  const lowerTitle = title.toLowerCase();

  if (
    /\b(staff|principal|distinguished|director|vp|vice president|head of|lead)\b/i.test(lowerTitle)
  ) {
    return 'lead';
  }
  if (/\b(senior|sr\.?|iii|iv|v)\b/i.test(lowerTitle)) {
    return 'senior';
  }
  if (/\b(junior|jr\.?|associate|entry|intern|internship|graduate|trainee)\b/i.test(lowerTitle)) {
    return 'entry';
  }
  if (/\b(mid|ii|intermediate)\b/i.test(lowerTitle)) {
    return 'mid';
  }

  if (description) {
    const clean = description.toLowerCase();
    if (/\b(staff|principal)\s+engineer\b/i.test(clean)) return 'lead';
    if (/\bsenior\s+(?:software|backend|frontend|fullstack|platform)?\s*engineer\b/i.test(clean)) {
      return 'senior';
    }
  }

  return null;
}

/**
 * Extracts explicit salary range or figure from job description text when feeds omit structured salary.
 */
export function extractSalaryFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const clean = text.replace(/\s+/g, ' ');

  // Pattern 1: "£65,000 - £145,000", "£65,000 and £145,000", "$140k - $180k", "€80,000–€110,000"
  const currencyRangeMatch = clean.match(
    /([£$€₹]\s?\d{1,3}(?:,\d{3})+|[£$€₹]\s?\d{2,3}k)\s*(?:-|–|—|to|and)\s*([£$€₹]?\s?\d{1,3}(?:,\d{3})+|[£$€₹]?\s?\d{2,3}k)/i,
  );
  if (currencyRangeMatch) {
    const start = currencyRangeMatch[1].replace(/\s+/g, '');
    const endRaw = currencyRangeMatch[2].replace(/\s+/g, '');
    const symbol = start[0];
    const end = /^[£$€₹]/.test(endRaw) ? endRaw : `${symbol}${endRaw}`;
    return `${start} - ${end}`;
  }

  // Pattern 2: Indian LPA notation ("₹25 - 40 LPA", "25 - 40 LPA")
  const lpaRangeMatch = clean.match(
    /([₹]?\s?\d{1,3}(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d{1,3}(?:\.\d+)?)\s*LPA\b/i,
  );
  if (lpaRangeMatch) {
    return `${lpaRangeMatch[1].replace(/\s+/g, '')} - ${lpaRangeMatch[2]} LPA`;
  }

  // Pattern 3: Currency code prefixes ("USD 140,000 - 180,000", "GBP 75,000")
  const isoRangeMatch = clean.match(
    /\b(USD|GBP|EUR|INR|CAD|AUD|CHF)\s+(\d{1,3}(?:,\d{3})+|\d{2,3}k)(?:\s*(?:-|–|—|to|and)\s*(\d{1,3}(?:,\d{3})+|\d{2,3}k))?/i,
  );
  if (isoRangeMatch) {
    return isoRangeMatch[3]
      ? `${isoRangeMatch[1].toUpperCase()} ${isoRangeMatch[2]} - ${isoRangeMatch[3]}`
      : `${isoRangeMatch[1].toUpperCase()} ${isoRangeMatch[2]}`;
  }

  return null;
}
