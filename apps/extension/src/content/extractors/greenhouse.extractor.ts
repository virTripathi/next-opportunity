import type { ExtractedJobData } from '@runglane/shared-types';
import { isSafeHttpUrl } from '@runglane/shared-types/url';

const SALARY_TAG_PATTERN = /^[$£€₹]|\d+\s*[-–—]\s*[$£€₹]?\d+|\/\s*(yr|year|hr|hour|mo|month)\b/i;

function normalizePageUrl(pageUrl: string): string {
  return pageUrl.startsWith('http://') || pageUrl.startsWith('https://')
    ? pageUrl
    : `https://${pageUrl}`;
}

function isGreenhouseUrl(urlObj: URL): boolean {
  const host = urlObj.hostname.toLowerCase();
  return (
    host === 'greenhouse.io' || host.endsWith('.greenhouse.io') || urlObj.searchParams.has('gh_jid')
  );
}

function findDetailsPane(titleEl: Element, document: Document): Element | null {
  const descEl = document.querySelector('.application-description');
  const companyEl = document.querySelector('.application-form-header--company-name');
  const targets = [descEl, companyEl].filter((el): el is Element => el !== null);

  for (const target of targets) {
    let node: Element | null = titleEl.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      if (node.contains(target)) {
        return node;
      }
      node = node.parentElement;
    }
  }

  return null;
}

function extractSafeTitleUrl(
  titleEl: Element,
  detailsPane: Element,
  baseUrl: string,
): string | null {
  const titleLink = titleEl.closest('a[href]') || detailsPane.querySelector('a[href*="gh_jid="]');
  const href = titleLink?.getAttribute('href')?.trim();
  if (!href) return null;

  try {
    const resolved = new URL(href, baseUrl).toString();
    return isSafeHttpUrl(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

function extractSourceJobId(resolvedTitleUrl: string | null, pageUrlObj: URL): string | null {
  const candidateUrls = [resolvedTitleUrl, pageUrlObj.toString()].filter((value): value is string =>
    Boolean(value),
  );

  for (const rawUrl of candidateUrls) {
    try {
      const parsed = new URL(rawUrl);
      const ghJid = parsed.searchParams.get('gh_jid');
      if (ghJid && /^\d+$/.test(ghJid)) {
        return ghJid;
      }
    } catch {
      // Ignore malformed candidate URL
    }
  }

  const pathMatch = pageUrlObj.pathname.match(/\/jobs\/(?:[^/]+\/)?(\d+)/i);
  return pathMatch ? pathMatch[1] : null;
}

function parseMetadataTags(
  detailsPane: Element,
  descEl: Element | null,
): { location: string | null; workMode: string | null; employmentType: string | null } {
  let location: string | null = null;
  let workMode: string | null = null;
  let employmentType: string | null = null;

  const tags = Array.from(detailsPane.querySelectorAll('.tag-container .tag-text'));
  for (const tag of tags) {
    if (descEl?.contains(tag) || tag.closest('.jben-form, form')) {
      continue;
    }

    const text = tag.textContent?.trim() || '';
    if (!text) continue;
    const lower = text.toLowerCase();

    if (lower === 'in person' || lower === 'on-site' || lower === 'onsite') {
      workMode ??= 'onsite';
      continue;
    }
    if (lower === 'remote') {
      workMode ??= 'remote';
      continue;
    }
    if (lower === 'hybrid') {
      workMode ??= 'hybrid';
      continue;
    }
    if (lower === 'full-time' || lower === 'full time') {
      employmentType ??= 'full_time';
      continue;
    }
    if (lower === 'part-time' || lower === 'part time') {
      employmentType ??= 'part_time';
      continue;
    }
    if (lower === 'contract') {
      employmentType ??= 'contract';
      continue;
    }
    if (lower === 'internship') {
      employmentType ??= 'internship';
      continue;
    }
    if (SALARY_TAG_PATTERN.test(text) || /\bper\s+(hour|year|month)\b/i.test(text)) {
      continue;
    }

    location ??= text;
  }

  return { location, workMode, employmentType };
}

/**
 * Extractor for Greenhouse job views, including my.greenhouse.io split-view search pages
 * where the URL stays on /jobs/search while the active details pane updates in place.
 */
export function extractFromGreenhouse(
  document: Document,
  pageUrl: string,
): ExtractedJobData | null {
  const safeUrl = normalizePageUrl(pageUrl);
  let urlObj: URL;
  try {
    urlObj = new URL(safeUrl);
  } catch {
    return null;
  }

  if (!isGreenhouseUrl(urlObj)) {
    return null;
  }

  const titleEl = document.querySelector('.application-form-header--title');
  const title = titleEl?.textContent?.trim() || '';
  if (!titleEl || !title) {
    return null;
  }

  const detailsPane = findDetailsPane(titleEl, document);
  if (!detailsPane) {
    return null;
  }

  const company =
    detailsPane.querySelector('.application-form-header--company-name')?.textContent?.trim() ||
    detailsPane
      .querySelector('.company-logo.large img.company-logo__logo[alt], img.company-logo__logo[alt]')
      ?.getAttribute('alt')
      ?.trim() ||
    '';

  if (!company) {
    return null;
  }

  const descEl = detailsPane.querySelector('.application-description');
  const rawDescription = descEl?.textContent?.trim() || '';
  const description = rawDescription ? rawDescription.slice(0, 15000) : null;

  const resolvedTitleUrl = extractSafeTitleUrl(titleEl, detailsPane, safeUrl);
  const sourceJobId = extractSourceJobId(resolvedTitleUrl, urlObj);
  const canonicalUrl = resolvedTitleUrl || safeUrl;
  const applyUrl = resolvedTitleUrl || safeUrl;
  const { location, workMode, employmentType } = parseMetadataTags(detailsPane, descEl);

  return {
    sourceJobId,
    canonicalUrl,
    applyUrl,
    title,
    company,
    description,
    location,
    workMode,
    employmentType,
    rawSalary: null,
    postedAt: null,
    confidence: 95,
    extractor: 'adapter',
  };
}
