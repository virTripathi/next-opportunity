import { ExtensionJobDetectionResult } from '@nextop/shared-types';
import { extractFromJsonLd } from './extractors/jsonld.extractor';
import { extractFromLinkedIn } from './extractors/linkedin.extractor';
import { extractFromGreenhouse } from './extractors/greenhouse.extractor';
import { extractFromHeuristics } from './extractors/heuristic.extractor';

const JOB_URL_PATTERNS = [
  /\/jobs\/[a-z0-9_-]+/i,
  /\/careers\/[a-z0-9_-]+\/[a-z0-9_-]+/i,
  /\/position\/[a-z0-9_-]+/i,
  /\/posting\/[a-z0-9_-]+/i,
  /boards\.greenhouse\.io\/[^/]+\/jobs\/\d+/i,
  /jobs\.lever\.co\/[^/]+\/[a-z0-9-]+/i,
  /linkedin\.com\/jobs\/view\/\d+/i,
  /linkedin\.com\/jobs\/.*[?&]currentJobId=\d+/i,
  /linkedin\.com\/jobs\/search.*currentJobId=\d+/i,
  /linkedin\.com\/jobs\/collections.*currentJobId=\d+/i,
  /ashbyhq\.com\/[^/]+\/[a-z0-9-]+/i,
  /workday\.com\/.*\/job\//i,
];

const JOB_HEADING_KEYWORDS = [
  'about the job',
  'about the role',
  'the role',
  'requirements',
  'qualifications',
  'responsibilities',
  'what you will do',
  "what you'll do",
  'what we are looking for',
  'key responsibilities',
  'minimum qualifications',
  'preferred qualifications',
  'who you are',
  'benefits',
];

export function detectJobPage(document: Document, pageUrl: string): ExtensionJobDetectionResult {
  const reasons: string[] = [];

  // Tier 1: Check Schema.org JSON-LD (universal standard)
  const jsonLdJob = extractFromJsonLd(document, pageUrl);
  if (jsonLdJob && jsonLdJob.title && (jsonLdJob.company || jsonLdJob.description)) {
    reasons.push('Verified via Schema.org JobPosting structured metadata');
    return {
      isJobPage: true,
      confidence: jsonLdJob.confidence,
      job: jsonLdJob,
      reasons,
    };
  }

  // Tier 2: Check Platform Adapters (e.g. LinkedIn standalone or split-view, Greenhouse)
  const linkedInJob = extractFromLinkedIn(document, pageUrl);
  if (linkedInJob && linkedInJob.title && (linkedInJob.company || linkedInJob.description)) {
    reasons.push('Verified via LinkedIn Job View adapter');
    return {
      isJobPage: true,
      confidence: linkedInJob.confidence,
      job: linkedInJob,
      reasons,
    };
  }

  const greenhouseJob = extractFromGreenhouse(document, pageUrl);
  if (greenhouseJob && greenhouseJob.title && greenhouseJob.company) {
    reasons.push('Verified via Greenhouse Job View adapter');
    return {
      isJobPage: true,
      confidence: greenhouseJob.confidence,
      job: greenhouseJob,
      reasons,
    };
  }

  // Tier 3: DOM & Semantic Heuristics
  let score = 0;

  // 1. URL pattern check (+35)
  const matchesUrl = JOB_URL_PATTERNS.some((pattern) => pattern.test(pageUrl));
  if (matchesUrl) {
    score += 35;
    reasons.push('URL matches standard job posting format');
  }

  // 2. Apply CTA check (+25)
  const bodyText = (document.body?.innerText || '').toLowerCase();
  const hasApplyButton =
    document.querySelector(
      'a[href*="apply" i], button[class*="apply" i], input[value*="apply" i], button[aria-label*="apply" i], a[class*="apply" i]',
    ) !== null ||
    bodyText.includes('apply now') ||
    bodyText.includes('easy apply') ||
    bodyText.includes('apply for this job') ||
    bodyText.includes('submit application') ||
    bodyText.includes('quick apply');

  if (hasApplyButton) {
    score += 25;
    reasons.push('Page contains job application action (Apply button/link)');
  }

  // 3. Job specification headings check (+25)
  const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4'));
  const headingTexts = headings.map((h) => (h.textContent || '').toLowerCase().trim());
  const foundKeywords = JOB_HEADING_KEYWORDS.filter((kw) =>
    headingTexts.some((ht) => ht.includes(kw)),
  );

  if (foundKeywords.length > 0) {
    score += Math.min(foundKeywords.length * 10, 25);
    reasons.push(`Contains job role headings: ${foundKeywords.slice(0, 3).join(', ')}`);
  }

  // 4. Negative signal: Check for listing/search page WITHOUT an active job details pane (-40)
  const multipleCards = document.querySelectorAll(
    '[class*="job-card"], [class*="jobCard"], [data-job-id], .job-search-card',
  );
  const searchInput = document.querySelector(
    'input[type="search"], input[placeholder*="search" i]',
  );
  const hasActiveJobDetails =
    document.querySelector(
      '#job-details, .jobs-search__job-details, #jobDescriptionText, .jobsearch-JobComponent, [data-testid="job-details"], [data-sdui-screen*="JobDetails"], [data-sdui-screen*="SemanticJobDetails"]',
    ) !== null ||
    pageUrl.includes('currentJobId=') ||
    pageUrl.includes('/jobs/view/');

  if (multipleCards.length > 3 && searchInput && !hasActiveJobDetails) {
    score -= 40;
    reasons.push('Page appears to be a search results listing without an active job view');
  }

  const isJobPage = score >= 60;

  if (isJobPage) {
    let heuristicJob = extractFromHeuristics(document, pageUrl);
    if (!heuristicJob || !heuristicJob.title) {
      // Synthesize fallback job data so the detected job page is never discarded
      const cleanTitle = (document.title || 'Job Opportunity')
        .replace(/\|.*$/, '')
        .replace(/-.*$/, '')
        .trim();
      heuristicJob = {
        canonicalUrl: pageUrl,
        applyUrl: pageUrl,
        title: cleanTitle || 'Job Opportunity',
        company: 'Company',
        description: document.body?.innerText?.slice(0, 10000) || null,
        location: null,
        workMode: null,
        employmentType: null,
        rawSalary: null,
        postedAt: null,
        confidence: score,
        extractor: 'heuristic',
      };
    }

    return {
      isJobPage: true,
      confidence: score,
      job: { ...heuristicJob, confidence: score },
      reasons,
    };
  }

  return {
    isJobPage: false,
    confidence: Math.max(score, 0),
    job: null,
    reasons: reasons.length > 0 ? reasons : ['No job posting indicators detected on this page'],
  };
}
