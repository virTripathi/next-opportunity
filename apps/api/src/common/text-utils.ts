import { Seniority, WorkMode } from '@next-opportunity/shared-types';

/**
 * Strips HTML tags and decodes common HTML entities to return clean plain text.
 */
export function stripHtml(input: string | null | undefined): string {
  if (!input) return '';

  return input
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?[^>]+(>|$)/g, ' ')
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
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
}

/**
 * Infers WorkMode from title, location string, or remote boolean flag.
 */
export function inferWorkMode(
  location: string | null | undefined,
  title: string | null | undefined,
  isRemoteFlag?: boolean,
): WorkMode | null {
  if (isRemoteFlag === true) return 'remote';

  const combined = `${location ?? ''} ${title ?? ''}`.toLowerCase();
  if (/\b(remote|anywhere|telecommute|distributed|wfh|work from home)\b/i.test(combined)) {
    return 'remote';
  }
  if (/\b(hybrid|partially remote|flexible)\b/i.test(combined)) {
    return 'hybrid';
  }
  if (/\b(on-site|onsite|in-office|office)\b/i.test(combined)) {
    return 'onsite';
  }

  return null;
}

/**
 * Infers Seniority level from job title and description text.
 */
export function inferSeniority(title: string, _description?: string | null): Seniority | null {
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

  return null;
}
