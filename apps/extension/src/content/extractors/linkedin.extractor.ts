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
  'notifications',
  'messaging',
]);

/**
 * Robust extractor for LinkedIn job pages, supporting:
 * 1. Dedicated standalone views (/jobs/view/<jobId>/)
 * 2. Search / collections split-view (/jobs/search-results/?currentJobId=<jobId> or /jobs/search/)
 * 3. Modern LinkedIn Scaffold two-pane layout (.scaffold-layout__detail)
 * 4. LinkedIn SDUI (Server-Driven UI) DOM architecture with obfuscated tokens
 */
export function extractFromLinkedIn(document: Document, pageUrl: string): ExtractedJobData | null {
  if (!pageUrl.includes('linkedin.com')) return null;

  const safeUrl =
    pageUrl.startsWith('http://') || pageUrl.startsWith('https://')
      ? pageUrl
      : `https://${pageUrl}`;

  // 1. Resolve LinkedIn Job ID and Clean Canonical URL
  let jobId: string | null = null;
  try {
    const urlObj = new URL(safeUrl);
    jobId = urlObj.searchParams.get('currentJobId');
    if (!jobId) {
      const match = urlObj.pathname.match(/\/jobs\/view\/(\d+)/i);
      if (match) jobId = match[1];
    }
  } catch {
    // fallback
  }

  if (!jobId) {
    const regexMatch =
      safeUrl.match(/[?&]currentJobId=(\d+)/i) || safeUrl.match(/\/jobs\/view\/(\d+)/i);
    if (regexMatch) jobId = regexMatch[1];
  }

  // Active list item card fallback if jobId is not in URL
  if (!jobId) {
    const activeCard =
      document.querySelector('.jobs-search-results-list__list-item--active') ||
      document.querySelector('.job-card-container--active') ||
      document.querySelector('.job-card-list--is-active') ||
      document.querySelector('li.jobs-search-results__list-item--active') ||
      document.querySelector('[data-occludable-job-id].active') ||
      document.querySelector('[data-occludable-job-id].selected') ||
      document.querySelector('li[data-occludable-job-id][aria-current="true"]');
    if (activeCard) {
      jobId =
        activeCard.getAttribute('data-occludable-job-id') ||
        activeCard.getAttribute('data-job-id') ||
        activeCard.querySelector('[data-job-id]')?.getAttribute('data-job-id') ||
        activeCard
          .querySelector('a[href*="/jobs/view/"]')
          ?.getAttribute('href')
          ?.match(/\/jobs\/view\/(\d+)/i)?.[1] ||
        null;
    }
  }

  // 2. Identify the Active Job Details Container
  // Supports modern Scaffold layout, legacy class names, and SDUI containers
  const detailsPane: Element =
    document.querySelector('[data-sdui-screen*="JobDetails"]') ||
    document.querySelector('[data-sdui-screen*="SemanticJobDetails"]') ||
    document.querySelector('.scaffold-layout__detail') ||
    document.querySelector('.jobs-search__job-details') ||
    document.querySelector('.jobs-search__job-details--container') ||
    document.querySelector('.jobs-details__main-content') ||
    document.querySelector('.job-view-layout') ||
    document.querySelector('[data-view-name*="job-details"]') ||
    document.querySelector('[data-view-name="job-full-details"]') ||
    document.querySelector('.job-details-jobs-unified-top-card__container--two-pane') ||
    document.querySelector('.job-details-jobs-unified-top-card') ||
    document.querySelector('.jobs-details') ||
    document
      .querySelector('#job-details')
      ?.closest(
        '.scaffold-layout__detail, .jobs-search__job-details, .job-view-layout, .jobs-details, main, [role="main"]',
      ) ||
    document.body ||
    document.documentElement;

  // 3. Extract Job ID from detailsPane link if not found in URL yet
  let detailsPaneJobId: string | null = null;
  const viewLink =
    detailsPane.querySelector('a[href*="/jobs/view/"]') ||
    document.querySelector('.scaffold-layout__detail a[href*="/jobs/view/"]') ||
    document.querySelector('a[href*="/jobs/view/"]');
  if (viewLink) {
    const match = viewLink.getAttribute('href')?.match(/\/jobs\/view\/(\d+)/i);
    if (match) detailsPaneJobId = match[1];
  }

  if (!jobId && detailsPaneJobId) {
    jobId = detailsPaneJobId;
  }

  // Detect whether detailsPane has not yet caught up to the selected jobId
  const detailsPaneIsStale = Boolean(jobId && detailsPaneJobId && jobId !== detailsPaneJobId);

  // 4. Extract Job Title
  let title = '';

  // Direct match: if jobId is known, check link for this specific job in detailsPane or document
  if (jobId) {
    const specificJobLink =
      detailsPane.querySelector(`a[href*="/jobs/view/${jobId}"]`) ||
      document.querySelector(`.scaffold-layout__detail a[href*="/jobs/view/${jobId}"]`);
    if (specificJobLink) {
      const txt = specificJobLink.textContent?.trim();
      if (txt && !GENERIC_TITLES.has(txt.toLowerCase()) && txt.length > 3) {
        title = txt;
      }
    }
  }

  // SDUI & Semantic link title (e.g. <a href=".../jobs/view/4258059731/...">Fullstack Javascript Engineer...</a>)
  if (!title && !detailsPaneIsStale) {
    const sduiTitleLink = detailsPane.querySelector('a[href*="/jobs/view/"]');
    if (sduiTitleLink) {
      const match = sduiTitleLink.getAttribute('href')?.match(/\/jobs\/view\/(\d+)/i);
      if (!jobId || !match || match[1] === jobId) {
        const txt = sduiTitleLink.textContent?.trim();
        if (txt && !GENERIC_TITLES.has(txt.toLowerCase()) && txt.length > 3) {
          title = txt;
        }
      }
    }
  }

  // Heading & Class selectors (only if detailsPane is not stale)
  if (!title && !detailsPaneIsStale) {
    const titleSelectors = [
      '.job-details-jobs-unified-top-card__job-title',
      '.jobs-unified-top-card__job-title',
      'h1.job-details-jobs-unified-top-card__job-title',
      'h2.job-details-jobs-unified-top-card__job-title',
      '.jobs-details__main-content h1',
      '.jobs-details__main-content h2',
      '.jobs-search__job-details h1',
      '.jobs-search__job-details h2',
      '.scaffold-layout__detail h1',
      '.job-details-jobs-unified-top-card__container--two-pane h1',
      '.top-card-layout__title',
      'h1.t-24',
      'h2.t-24',
      'h1.inline',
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

  // Fallback to active card in left list if jobId is known
  if (!title && jobId) {
    const activeCard =
      document.querySelector(`[data-occludable-job-id="${jobId}"]`) ||
      document.querySelector(`[data-job-id="${jobId}"]`) ||
      document.querySelector(`li[data-occludable-job-id*="${jobId}"]`) ||
      document.querySelector(`[data-job-id*="${jobId}"]`);

    const cardTitle = activeCard
      ?.querySelector(
        '.job-card-list__title, a.job-card-container__link, a.job-card-list__title--link, strong',
      )
      ?.textContent?.trim();
    if (cardTitle && !GENERIC_TITLES.has(cardTitle.toLowerCase()) && cardTitle.length > 3) {
      title = cardTitle;
    }
  }

  // Fallback to first h1 in detailsPane
  if (!title && detailsPane !== document.body && detailsPane !== document.documentElement) {
    const h1 = detailsPane.querySelector('h1');
    const txt = h1?.textContent?.trim();
    if (txt && !GENERIC_TITLES.has(txt.toLowerCase()) && txt.length > 3) {
      title = txt;
    }
  }

  // Fallback to document title tags ("Title | Company | LinkedIn" or "(n) Title | Company | LinkedIn")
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
    // Strip notification badges like "(3) " or "(99+) "
    const cleaned = rawTitle.replace(/^\(\d+\+?\)\s*/, '').trim();
    const titleMatch = cleaned.match(/^(.*?)\s*\|\s*([^|]+)\s*\|\s*LinkedIn$/i);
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

  // 5. Extract Company Name
  let company = '';

  // Top-card company selectors (only if detailsPane is not stale)
  if (!detailsPaneIsStale) {
    const companySelectors = [
      '.job-details-jobs-unified-top-card__company-name a',
      '.job-details-jobs-unified-top-card__company-name',
      '.jobs-unified-top-card__company-name a',
      '.jobs-unified-top-card__company-name',
      '.jobs-details__main-content a[href*="/company/"]',
      '.jobs-search__job-details a[href*="/company/"]',
      '.scaffold-layout__detail a[href*="/company/"]',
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

    // SDUI company link (e.g. <a href="https://www.linkedin.com/company/bairesdev/life/">BairesDev</a>)
    if (!company) {
      const sduiCompanyLink = detailsPane.querySelector('a[href*="/company/"]');
      if (sduiCompanyLink) {
        const txt = sduiCompanyLink.textContent?.trim();
        if (txt && txt.length > 0 && txt.length < 100) {
          company = txt;
        }
      }
    }

    // SDUI aria-label (e.g. aria-label="Company, BairesDev.")
    if (!company) {
      const companyAria = detailsPane.querySelector('[aria-label^="Company,"]');
      if (companyAria) {
        const label = companyAria.getAttribute('aria-label') || '';
        const parsed = label
          .replace(/^Company,\s*/i, '')
          .replace(/\.$/, '')
          .trim();
        if (parsed) company = parsed;
      }
    }

    // Logo alt text (e.g. alt="Company logo for, BairesDev.")
    if (!company) {
      const logoImg = detailsPane.querySelector('img[alt*="Company logo for"]');
      if (logoImg) {
        const alt = logoImg.getAttribute('alt') || '';
        const parsed = alt
          .replace(/^Company logo for,\s*/i, '')
          .replace(/\.$/, '')
          .trim();
        if (parsed) company = parsed;
      }
    }
  }

  // Fallback to active card in left list
  if (!company && jobId) {
    const activeCard =
      document.querySelector(`[data-occludable-job-id="${jobId}"]`) ||
      document.querySelector(`[data-job-id="${jobId}"]`) ||
      document.querySelector(`li[data-occludable-job-id*="${jobId}"]`) ||
      document.querySelector(`[data-job-id*="${jobId}"]`);

    const cardCompany = activeCard
      ?.querySelector('.job-card-container__primary-description, .artdeco-entity-lockup__subtitle')
      ?.textContent?.trim();
    if (cardCompany) company = cardCompany;
  }

  // Fallback to document title parsed company
  if (!company && titleCompanyFromDoc && !detailsPaneIsStale) {
    company = titleCompanyFromDoc.company;
  }

  // 6. Extract Location
  let location: string | null = null;
  if (!detailsPaneIsStale) {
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
  }

  // Fallback to active card location
  if (!location && jobId) {
    const activeCard =
      document.querySelector(`[data-occludable-job-id="${jobId}"]`) ||
      document.querySelector(`[data-job-id="${jobId}"]`);
    const cardLoc = activeCard
      ?.querySelector('.job-card-container__metadata-item')
      ?.textContent?.trim();
    if (cardLoc) {
      location = cardLoc;
    }
  }

  // Fallback location from candidate paragraphs containing "ago" or "apply"
  if (!location) {
    const candidateParagraphs = Array.from(detailsPane.querySelectorAll('p, div, span'));
    for (const el of candidateParagraphs) {
      const txt = el.textContent?.trim() || '';
      if (
        txt.includes('·') &&
        (txt.includes('ago') || txt.includes('apply') || txt.includes('applicant'))
      ) {
        const parts = txt.split('·');
        const first = parts[0]?.trim();
        if (
          first &&
          first.length > 2 &&
          first.length < 80 &&
          !first.toLowerCase().includes('job')
        ) {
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
  else if (
    detailsText.includes('on-site') ||
    detailsText.includes('onsite') ||
    titleLower.includes('on-site')
  )
    workMode = 'onsite';

  if (detailsText.includes('full-time') || detailsText.includes('full time'))
    employmentType = 'full_time';
  else if (detailsText.includes('part-time') || detailsText.includes('part time'))
    employmentType = 'part_time';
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
    : safeUrl.split('?')[0];

  if (!applyUrl) {
    applyUrl = canonicalUrl;
  }

  // 9. Extract Description
  let description: string | null = null;
  if (!detailsPaneIsStale) {
    const descEl =
      detailsPane.querySelector('#job-details') ||
      document.querySelector('#job-details') ||
      detailsPane.querySelector('.jobs-description-content__text') ||
      detailsPane.querySelector('.jobs-description__content') ||
      detailsPane.querySelector('.jobs-box__html-content') ||
      detailsPane.querySelector('.jobs-description') ||
      detailsPane.querySelector('.show-more-less-html__markup');

    description = descEl?.textContent?.trim() || null;

    if (!description) {
      // Search both detailsPane and document for "About the job" or "About the role" heading
      const candidateNodes = Array.from(document.querySelectorAll('h1, h2, h3, h4, p, span, div'));
      for (const node of candidateNodes) {
        const headingText = (node.textContent || '').trim().toLowerCase();
        if (
          headingText === 'about the job' ||
          headingText.startsWith('about the job') ||
          headingText === 'about the role'
        ) {
          const container =
            node.closest('section') ||
            node.closest('article') ||
            node.parentElement?.parentElement ||
            node.parentElement;
          const text = container?.textContent?.trim() || '';
          if (text.length > 100) {
            description = text;
            break;
          }
        }
      }
    }

    if (description) {
      description = description
        .replace(/^About the job\s*/i, '')
        .replace(/^About the role\s*/i, '')
        .trim();
    }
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
