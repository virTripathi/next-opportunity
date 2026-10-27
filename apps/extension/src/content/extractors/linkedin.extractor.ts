import { ExtractedJobData } from '@next-opportunity/shared-types';

const GENERIC_TITLES = new Set([
  'jobs that match your profile',
  'jobs you may be interested in',
  'recent searches',
  'recommended jobs',
  'search',
  'jobs',
  'linkedin',
  'feed',
]);

/**
 * Robust extractor for LinkedIn job pages, supporting:
 * 1. Dedicated standalone views (/jobs/view/<jobId>/)
 * 2. Search / collections split-view (/jobs/search-results/?currentJobId=<jobId> or /jobs/search/)
 * 3. LinkedIn's modern SDUI (Server-Driven UI) DOM architecture with obfuscated tokens
 */
export function extractFromLinkedIn(document: Document, pageUrl: string): ExtractedJobData | null {
  if (!pageUrl.includes('linkedin.com')) return null;

  // 1. Resolve LinkedIn Job ID and Clean Canonical URL
  let jobId: string | null = null;
  try {
    const urlObj = new URL(pageUrl);
    jobId = urlObj.searchParams.get('currentJobId');
    if (!jobId) {
      const match = urlObj.pathname.match(/\/jobs\/view\/(\d+)/i);
      if (match) jobId = match[1];
    }
  } catch {
    // fallback
  }

  // 2. Identify the Active Job Details Container
  // Supports both legacy class names and modern LinkedIn SDUI containers
  const detailsPane: Element =
    document.querySelector('[data-sdui-screen*="JobDetails"]') ||
    document.querySelector('[data-sdui-screen*="SemanticJobDetails"]') ||
    document.querySelector('.jobs-search__job-details') ||
    document.querySelector('.jobs-search__job-details--container') ||
    document.querySelector('.jobs-details__main-content') ||
    document.querySelector('.job-details-jobs-unified-top-card') ||
    document.querySelector('.jobs-details') ||
    document.querySelector('#job-details')?.closest('div') ||
    document.body ||
    document.documentElement;

  // 3. Extract Job ID from detailsPane link if not found in URL yet
  if (!jobId) {
    const viewLink = detailsPane.querySelector('a[href*="/jobs/view/"]');
    if (viewLink) {
      const match = viewLink.getAttribute('href')?.match(/\/jobs\/view\/(\d+)/i);
      if (match) jobId = match[1];
    }
  }

  // 4. Extract Job Title
  let title = '';

  // SDUI & Semantic link title (e.g. <a href=".../jobs/view/4258059731/...">Fullstack Javascript Engineer...</a>)
  const sduiTitleLink = detailsPane.querySelector('a[href*="/jobs/view/"]');
  if (sduiTitleLink) {
    const txt = sduiTitleLink.textContent?.trim();
    if (txt && !GENERIC_TITLES.has(txt.toLowerCase()) && txt.length > 3) {
      title = txt;
    }
  }

  // Legacy title selectors
  if (!title) {
    const titleSelectors = [
      '.job-details-jobs-unified-top-card__job-title',
      '.jobs-unified-top-card__job-title',
      'h1.job-details-jobs-unified-top-card__job-title',
      'h2.job-details-jobs-unified-top-card__job-title',
      '.jobs-details__main-content h1',
      '.jobs-details__main-content h2',
      '.jobs-search__job-details h1',
      '.jobs-search__job-details h2',
      '.top-card-layout__title',
      'h1.t-24',
      'h2.t-24',
    ];

    for (const sel of titleSelectors) {
      const el = detailsPane.querySelector(sel);
      const txt = el?.textContent?.trim();
      if (txt && !GENERIC_TITLES.has(txt.toLowerCase()) && txt.length > 3) {
        title = txt;
        break;
      }
    }
  }

  // Fallback to document title tags ("Title | Company | LinkedIn")
  // Note: LinkedIn SPA may have multiple <title> elements in <head>
  let titleCompanyFromDoc: { title: string; company: string } | null = null;
  const candidateTitles: string[] = [];
  if (document.title) candidateTitles.push(document.title);
  const titleElements = Array.from(document.querySelectorAll('title'));
  for (const t of titleElements) {
    if (t.textContent) candidateTitles.push(t.textContent.trim());
  }
  const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
  if (ogTitle) candidateTitles.push(ogTitle.trim());

  for (const rawTitle of candidateTitles) {
    const titleMatch = rawTitle.match(/^(.*?)\s*\|\s*([^|]+)\s*\|\s*LinkedIn$/i);
    if (titleMatch) {
      const parsedTitle = titleMatch[1].trim();
      const parsedCompany = titleMatch[2].trim();
      if (!GENERIC_TITLES.has(parsedTitle.toLowerCase()) && parsedTitle.length > 3) {
        titleCompanyFromDoc = { title: parsedTitle, company: parsedCompany };
        break;
      }
    }
  }

  if (!title && titleCompanyFromDoc) {
    title = titleCompanyFromDoc.title;
  }

  // Fallback to active card in left list
  if (!title && jobId) {
    const activeCard = document.querySelector(`[data-job-id="${jobId}"]`);
    const cardTitle = activeCard
      ?.querySelector('.job-card-list__title, a.job-card-container__link')
      ?.textContent?.trim();
    if (cardTitle && !GENERIC_TITLES.has(cardTitle.toLowerCase())) {
      title = cardTitle;
    }
  }

  // 5. Extract Company Name
  let company = '';

  // SDUI company link (e.g. <a href="https://www.linkedin.com/company/bairesdev/life/">BairesDev</a>)
  const sduiCompanyLink = detailsPane.querySelector('a[href*="/company/"]');
  if (sduiCompanyLink) {
    const txt = sduiCompanyLink.textContent?.trim();
    if (txt && txt.length > 0 && txt.length < 100) {
      company = txt;
    }
  }

  // SDUI aria-label (e.g. aria-label="Company, BairesDev.")
  if (!company) {
    const companyAria = detailsPane.querySelector('[aria-label^="Company,"]');
    if (companyAria) {
      const label = companyAria.getAttribute('aria-label') || '';
      const parsed = label.replace(/^Company,\s*/i, '').replace(/\.$/, '').trim();
      if (parsed) company = parsed;
    }
  }

  // Logo alt text (e.g. alt="Company logo for, BairesDev.")
  if (!company) {
    const logoImg = detailsPane.querySelector('img[alt*="Company logo for"]');
    if (logoImg) {
      const alt = logoImg.getAttribute('alt') || '';
      const parsed = alt.replace(/^Company logo for,\s*/i, '').replace(/\.$/, '').trim();
      if (parsed) company = parsed;
    }
  }

  // Legacy company selectors
  if (!company) {
    const companySelectors = [
      '.job-details-jobs-unified-top-card__company-name a',
      '.job-details-jobs-unified-top-card__company-name',
      '.jobs-unified-top-card__company-name a',
      '.jobs-unified-top-card__company-name',
      '.jobs-details__main-content a[href*="/company/"]',
      '.jobs-search__job-details a[href*="/company/"]',
      'a[data-tracking-control-name*="company_name"]',
      '.topcard__flavor--black-link',
    ];
    for (const sel of companySelectors) {
      const el = detailsPane.querySelector(sel);
      const txt = el?.textContent?.trim();
      if (txt && txt.length > 0 && txt.length < 100) {
        company = txt;
        break;
      }
    }
  }

  // Fallback to title match
  if (!company && titleCompanyFromDoc) {
    company = titleCompanyFromDoc.company;
  }

  // Fallback to active card
  if (!company && jobId) {
    const activeCard = document.querySelector(`[data-job-id="${jobId}"]`);
    const cardCompany = activeCard
      ?.querySelector(
        '.job-card-container__primary-description, .artdeco-entity-lockup__subtitle',
      )
      ?.textContent?.trim();
    if (cardCompany) company = cardCompany;
  }

  // 6. Extract Location
  let location: string | null = null;
  const locationEl = detailsPane.querySelector('span.l4jgeo');
  if (locationEl && locationEl.textContent) {
    location = locationEl.textContent.trim();
  }

  if (!location) {
    const locationSelectors = [
      '.job-details-jobs-unified-top-card__primary-description-container',
      '.job-details-jobs-unified-top-card__bullet',
      '.jobs-unified-top-card__bullet',
      '.topcard__flavor--bullet',
    ];
    for (const sel of locationSelectors) {
      const el = detailsPane.querySelector(sel);
      const txt = el?.textContent?.trim();
      if (txt) {
        const parts = txt.split(/·|•/);
        location = parts[0]?.trim() || txt;
        break;
      }
    }
  }

  // Fallback location from bullet lines containing "ago" or "apply"
  if (!location) {
    const candidateParagraphs = Array.from(detailsPane.querySelectorAll('p, div, span'));
    for (const el of candidateParagraphs) {
      const txt = el.textContent?.trim() || '';
      if (txt.includes('·') && (txt.includes('ago') || txt.includes('apply') || txt.includes('applicant'))) {
        const parts = txt.split('·');
        const first = parts[0]?.trim();
        if (first && first.length > 2 && first.length < 80 && !first.toLowerCase().includes('job')) {
          location = first;
          break;
        }
      }
    }
  }

  // 7. Extract Badges: Work Mode & Employment Type
  let workMode: string | null = null;
  let employmentType: string | null = null;

  const detailsText = (detailsPane.textContent || '').toLowerCase();
  const titleLower = `${title} ${location || ''}`.toLowerCase();

  if (detailsText.includes('remote') || titleLower.includes('remote')) workMode = 'remote';
  else if (detailsText.includes('hybrid') || titleLower.includes('hybrid')) workMode = 'hybrid';
  else if (detailsText.includes('on-site') || detailsText.includes('onsite') || titleLower.includes('on-site')) workMode = 'onsite';

  if (detailsText.includes('full-time') || detailsText.includes('full time')) employmentType = 'full_time';
  else if (detailsText.includes('part-time') || detailsText.includes('part time')) employmentType = 'part_time';
  else if (detailsText.includes('contract')) employmentType = 'contract';
  else if (detailsText.includes('internship')) employmentType = 'internship';

  // 8. Extract Apply Link (Unwrapping safety redirect if present)
  let applyUrl: string | null = null;

  const applyLinks = Array.from(detailsPane.querySelectorAll('a[href]'));
  const baseUrl = typeof window !== 'undefined' ? window.location.href : 'https://www.linkedin.com';

  for (const a of applyLinks) {
    const href = a.getAttribute('href') || '';
    const aria = (a.getAttribute('aria-label') || '').toLowerCase();
    const text = (a.textContent || '').toLowerCase().trim();

    if (
      href.includes('/safety/go/?url=') ||
      aria.includes('apply') ||
      text === 'apply' ||
      text === 'easy apply'
    ) {
      if (href.includes('/safety/go/?url=')) {
        try {
          const parsed = new URL(href, baseUrl);
          const dest = parsed.searchParams.get('url');
          if (dest) {
            const destUrl = new URL(dest);
            destUrl.searchParams.delete('utm_source');
            destUrl.searchParams.delete('utm_medium');
            destUrl.searchParams.delete('utm_campaign');
            applyUrl = destUrl.toString();
            break;
          }
        } catch {
          applyUrl = href;
          break;
        }
      } else if (!href.startsWith('javascript:') && !href.startsWith('#')) {
        try {
          applyUrl = new URL(href, baseUrl).toString();
        } catch {
          applyUrl = href;
        }
        break;
      }
    }
  }

  const canonicalUrl = jobId
    ? `https://www.linkedin.com/jobs/view/${jobId}/`
    : pageUrl.split('?')[0];

  if (!applyUrl) {
    applyUrl = canonicalUrl;
  }

  // 9. Extract Description
  const descEl =
    detailsPane.querySelector('#job-details') ||
    document.querySelector('#job-details') ||
    detailsPane.querySelector('.jobs-description-content__text') ||
    detailsPane.querySelector('.jobs-description__content') ||
    detailsPane.querySelector('.jobs-box__html-content') ||
    detailsPane.querySelector('.show-more-less-html__markup');

  let description = descEl?.textContent?.trim() || null;

  if (!description) {
    // Search both detailsPane and document for "About the job" or "About the role" heading
    const candidateNodes = Array.from(document.querySelectorAll('h1, h2, h3, h4, p, span, div'));
    for (const node of candidateNodes) {
      const headingText = (node.textContent || '').trim().toLowerCase();
      if (headingText === 'about the job' || headingText.startsWith('about the job') || headingText === 'about the role') {
        const container = node.closest('section') || node.closest('article') || node.parentElement?.parentElement || node.parentElement;
        const text = container?.textContent?.trim() || '';
        if (text.length > 100) {
          description = text;
          break;
        }
      }
    }
  }

  if (description) {
    description = description.replace(/^About the job\s*/i, '').replace(/^About the role\s*/i, '').trim();
  }

  // Must have a title and (company or description or URL)
  if (!title) {
    return null;
  }

  return {
    sourceJobId: jobId || null,
    canonicalUrl,
    applyUrl,
    title,
    company: company || 'Company',
    description: description || 'Job posting description viewable on LinkedIn.',
    location,
    workMode,
    employmentType,
    rawSalary: null,
    postedAt: null,
    confidence: 95,
    extractor: 'adapter',
  };
}
