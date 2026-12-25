import type { ExtractedJobData } from '@nextop/shared-types';
import { isSafeHttpUrl } from '@nextop/shared-types/url';

const GENERIC_PAGE_TITLES = new Set([
  'home',
  'jobs',
  'careers',
  'search',
  'feed',
  'dashboard',
  'linkedin',
  'apply',
]);

const GENERIC_SUBDOMAINS = new Set([
  'www',
  'my',
  'jobs',
  'job-boards',
  'boards',
  'careers',
  'apply',
  'app',
  'talent',
  'recruiting',
  'hiring',
]);

function extractCompanyFromHostname(pageUrl: string): string {
  try {
    const labels = new URL(pageUrl).hostname.toLowerCase().split('.').filter(Boolean);
    const domainLabels = labels.length > 1 ? labels.slice(0, -1) : labels;
    const candidate = domainLabels.find((label) => !GENERIC_SUBDOMAINS.has(label));
    if (!candidate) {
      return 'Company';
    }
    return candidate.charAt(0).toUpperCase() + candidate.slice(1);
  } catch {
    return 'Company';
  }
}

/**
 * Universal heuristic extractor for company career pages and arbitrary job boards.
 * Extracts content based on semantic HTML structure and common layout conventions.
 */
export function extractFromHeuristics(
  document: Document,
  pageUrl: string,
): ExtractedJobData | null {
  // 1. Job Title (h1 -> h2 -> document.title)
  let title = '';

  const h1 = document.querySelector('h1');
  const h1Text = h1?.textContent?.trim() || '';
  if (
    h1Text &&
    h1Text.length >= 3 &&
    h1Text.length <= 200 &&
    !GENERIC_PAGE_TITLES.has(h1Text.toLowerCase())
  ) {
    title = h1Text;
  }

  if (!title) {
    const headings = Array.from(document.querySelectorAll('h2, h3'));
    for (const h of headings) {
      const txt = h.textContent?.trim() || '';
      if (txt.length >= 4 && txt.length <= 150 && !GENERIC_PAGE_TITLES.has(txt.toLowerCase())) {
        title = txt;
        break;
      }
    }
  }

  if (!title) {
    const docTitle = document.title || '';
    const parts = docTitle.split(/\||–|—|-/);
    if (
      parts[0] &&
      parts[0].trim().length >= 4 &&
      !GENERIC_PAGE_TITLES.has(parts[0].trim().toLowerCase())
    ) {
      title = parts[0].trim();
    }
  }

  if (!title) {
    return null;
  }

  // 2. Company Name
  let company = '';
  const ogSiteName = document
    .querySelector('meta[property="og:site_name"]')
    ?.getAttribute('content');
  if (ogSiteName) {
    company = ogSiteName.trim();
  }

  if (!company) {
    // Attempt parsing document title e.g. "Senior Software Engineer at Stripe" or "Staff Engineer | Figma"
    const docTitle = document.title;
    const match = docTitle.match(/(?:at|@|[-|–—])\s*([^|–—-]+)$/i);
    if (match && match[1] && !GENERIC_PAGE_TITLES.has(match[1].trim().toLowerCase())) {
      company = match[1].trim();
    }
  }

  if (!company) {
    company = extractCompanyFromHostname(pageUrl);
  }

  // 3. Apply Link / Button
  let applyUrl: string | null = null;
  const applyLinks = Array.from(document.querySelectorAll('a[href]'));
  for (const a of applyLinks) {
    const href = a.getAttribute('href') || '';
    const text = (a.textContent || '').toLowerCase().trim();
    const aria = (a.getAttribute('aria-label') || '').toLowerCase();

    if (
      text.includes('apply now') ||
      text.includes('apply for this job') ||
      text.includes('submit application') ||
      text.includes('easy apply') ||
      aria.includes('apply') ||
      (text === 'apply' && href.length > 1)
    ) {
      try {
        const resolvedUrl = new URL(href, pageUrl).toString();
        if (isSafeHttpUrl(resolvedUrl)) {
          applyUrl = resolvedUrl;
          break;
        }
      } catch {
        // Continue
      }
    }
  }

  // 4. Job Description
  const mainContainer =
    document.querySelector('main') ||
    document.querySelector('article') ||
    document.querySelector('[role="main"]') ||
    document.body;

  let description: string | null = null;
  if (mainContainer) {
    const paragraphs = Array.from(mainContainer.querySelectorAll('p, ul, ol, section'));
    const textBlocks = paragraphs
      .map((p) => p.textContent?.trim() || '')
      .filter((t) => t.length > 30);

    if (textBlocks.length > 0) {
      description = textBlocks.join('\n\n');
    } else {
      description = mainContainer.textContent?.trim() || null;
    }
  }

  // Work Mode heuristic
  let workMode: string | null = null;
  const fullTextLower = `${title} ${description || ''}`.toLowerCase();
  if (fullTextLower.includes('remote')) workMode = 'remote';
  else if (fullTextLower.includes('hybrid')) workMode = 'hybrid';
  else if (fullTextLower.includes('on-site') || fullTextLower.includes('onsite'))
    workMode = 'onsite';

  // Calculate confidence score (heuristic base: 65)
  let confidence = 50;
  if (h1) confidence += 15;
  if (applyUrl) confidence += 15;
  if (description && description.length > 200) confidence += 10;

  return {
    canonicalUrl: pageUrl,
    applyUrl,
    title,
    company,
    description: description ? description.slice(0, 15000) : null,
    location: null,
    workMode,
    employmentType: null,
    rawSalary: null,
    postedAt: null,
    confidence: Math.min(confidence, 80),
    extractor: 'heuristic',
  };
}
