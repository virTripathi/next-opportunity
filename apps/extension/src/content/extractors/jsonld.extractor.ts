import type { ExtractedJobData } from '@next-opportunity/shared-types';
import { isSafeHttpUrl } from '@next-opportunity/shared-types/url';

/**
 * Extracts job posting data from Schema.org JSON-LD scripts (<script type="application/ld+json">).
 * High reliability across modern ATS platforms (Greenhouse, Lever, Ashby, Indeed, Workday).
 */
export function extractFromJsonLd(document: Document, pageUrl: string): ExtractedJobData | null {
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');

  for (const script of Array.from(scripts)) {
    try {
      const content = script.textContent?.trim();
      if (!content) continue;

      const parsed = JSON.parse(content);
      const jobObject = findJobPostingObject(parsed);

      if (jobObject) {
        return parseJobPostingSchema(jobObject, pageUrl);
      }
    } catch {
      // Continue to next script tag if parsing fails
    }
  }

  return null;
}

function findJobPostingObject(obj: any): any | null {
  if (!obj || typeof obj !== 'object') return null;

  if (
    obj['@type'] === 'JobPosting' ||
    (Array.isArray(obj['@type']) && obj['@type'].includes('JobPosting'))
  ) {
    return obj;
  }

  if (Array.isArray(obj)) {
    for (const item of obj) {
      const match = findJobPostingObject(item);
      if (match) return match;
    }
  }

  if (Array.isArray(obj['@graph'])) {
    for (const item of obj['@graph']) {
      const match = findJobPostingObject(item);
      if (match) return match;
    }
  }

  return null;
}

function parseJobPostingSchema(item: any, pageUrl: string): ExtractedJobData {
  const title = item.title || item.name || '';

  // Hiring organization / Company
  let company = '';
  if (typeof item.hiringOrganization === 'string') {
    company = item.hiringOrganization;
  } else if (item.hiringOrganization && typeof item.hiringOrganization === 'object') {
    company = item.hiringOrganization.name || item.hiringOrganization.legalName || '';
  }

  // Location
  let location: string | null = null;
  if (item.jobLocation) {
    if (typeof item.jobLocation === 'string') {
      location = item.jobLocation;
    } else if (item.jobLocation.address) {
      const addr = item.jobLocation.address;
      if (typeof addr === 'string') {
        location = addr;
      } else {
        const parts = [addr.addressLocality, addr.addressRegion, addr.addressCountry].filter(
          Boolean,
        );
        location = parts.join(', ') || null;
      }
    }
  }

  // Work Mode (Remote / Hybrid / Onsite)
  let workMode: string | null = null;
  const locationType = String(item.jobLocationType || '').toLowerCase();
  const descLower = String(item.description || '').toLowerCase();
  if (
    locationType.includes('telecommute') ||
    location?.toLowerCase().includes('remote') ||
    descLower.includes('fully remote')
  ) {
    workMode = 'remote';
  } else if (location?.toLowerCase().includes('hybrid') || descLower.includes('hybrid')) {
    workMode = 'hybrid';
  } else if (location) {
    workMode = 'onsite';
  }

  // Salary
  let rawSalary: string | null = null;
  if (item.baseSalary) {
    const val = item.baseSalary.value;
    const currency = item.baseSalary.currency || '$';
    if (typeof val === 'number') {
      rawSalary = `${currency}${val.toLocaleString()}`;
    } else if (typeof val === 'object' && val !== null) {
      if (val.minValue && val.maxValue) {
        rawSalary = `${currency}${val.minValue.toLocaleString()} - ${currency}${val.maxValue.toLocaleString()}`;
      } else if (val.value) {
        rawSalary = `${currency}${val.value.toLocaleString()}`;
      }
    }
  }

  // Strip raw HTML from description while preserving paragraphs
  const cleanDescription = item.description ? stripHtmlTags(item.description) : null;

  // Identifier / sourceJobId
  let sourceJobId: string | null = null;
  if (item.identifier) {
    if (typeof item.identifier === 'string') {
      sourceJobId = item.identifier;
    } else if (typeof item.identifier === 'object' && item.identifier.value) {
      sourceJobId = String(item.identifier.value);
    }
  } else if (item['@id'] && typeof item['@id'] === 'string' && !item['@id'].startsWith('http')) {
    sourceJobId = item['@id'];
  }

  const hasExplicitUrl = typeof item.url === 'string' && item.url.trim().length > 0;
  const safePageUrl = hasExplicitUrl && isSafeHttpUrl(item.url) ? item.url : pageUrl;
  const directApplyUrl =
    item.directApply && (!hasExplicitUrl || isSafeHttpUrl(item.url)) && isSafeHttpUrl(safePageUrl)
      ? safePageUrl
      : null;

  return {
    sourceJobId,
    canonicalUrl: safePageUrl,
    applyUrl: directApplyUrl,
    title: String(title).trim(),
    company: String(company).trim(),
    description: cleanDescription,
    location,
    workMode,
    employmentType: item.employmentType ? String(item.employmentType).toLowerCase() : null,
    rawSalary,
    postedAt: item.datePosted || null,
    confidence: 95,
    extractor: 'json-ld',
  };
}

function stripHtmlTags(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
