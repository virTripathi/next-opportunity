import type { AtsPlatformId, JobFormGateResult } from '@runglane/shared-types';
import { escapeCssIdentifier } from './dom-compat';
import {
  isNonApplicationChrome,
  isSearchOrUiControl,
  NON_APP_CHROME_SELECTOR,
} from './dom-filters';

export interface FormGateOptions {
  hasJobBreadcrumb?: boolean;
  manualOverride?: boolean;
}

const ATS_PATTERNS: Array<{
  platform: AtsPlatformId;
  hostSuffixes: readonly string[];
  pathRegex?: RegExp;
  searchParam?: string;
  domSelector?: string;
}> = [
  {
    platform: 'workday',
    hostSuffixes: ['myworkdayjobs.com'],
    domSelector:
      '[data-automation-id="workdayApplicationFrame"], [data-automation-id="applyManually"], [data-automation-id="jobPostingHeader"], [data-automation-id="signInForm"], [data-automation-id^="legalNameSection"], [data-automation-id="addressSection"]',
  },
  {
    platform: 'greenhouse',
    hostSuffixes: ['boards.greenhouse.io', 'job-boards.greenhouse.io'],
    searchParam: 'gh_jid',
    domSelector:
      '#application_form, #application-form, form.application--form, form[action*="greenhouse"], input[name^="job_application["]',
  },
  {
    platform: 'bamboohr',
    hostSuffixes: ['bamboohr.com'],
    pathRegex: /\/careers\/\d+/i,
    domSelector: '#job-application-form, form[action*="bamboohr"]',
  },
  {
    platform: 'zohorecruit',
    hostSuffixes: [
      'zohorecruit.com',
      'zohorecruit.in',
      'zohorecruit.eu',
      'zohorecruit.com.au',
      'zohorecruit.jp',
      'zohorecruit.cn',
    ],
    pathRegex: /\/jobs\/Careers\/\d+/i,
    domSelector: '[id^="rec-form_"], rec-job-apply, .zohorecruit-application',
  },
  {
    platform: 'manatal',
    hostSuffixes: ['careers-page.com'],
    pathRegex: /\/jobs\/[^/]+\/apply/i,
    domSelector: 'form.job-application-form, [data-testid="application-form"]',
  },
  {
    platform: 'lever',
    hostSuffixes: ['jobs.lever.co'],
    domSelector: '.application-form, #lever-jobs-container',
  },
  {
    platform: 'ashby',
    hostSuffixes: ['jobs.ashbyhq.com'],
    domSelector: '.ashby-application-form',
  },
  {
    platform: 'icims',
    hostSuffixes: ['icims.com'],
    domSelector: '#icims_content_iframe, [id^="iCIMS_"]',
  },
  {
    platform: 'smartrecruiters',
    hostSuffixes: ['smartrecruiters.com'],
    domSelector: '.smart-application-form',
  },
  {
    platform: 'oracle',
    hostSuffixes: ['oraclecloud.com', 'taleo.net'],
    pathRegex: /CandidateExperience/i,
    domSelector: 'oj-input-text, #ftl-form',
  },
  {
    platform: 'successfactors',
    hostSuffixes: ['successfactors.com', 'successfactors.eu'],
  },
];

function hostMatchesSuffix(hostname: string, suffixes: readonly string[]): boolean {
  const normalized = hostname.toLowerCase().replace(/\.+$/, '');
  return suffixes.some((suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`));
}

function parseUrlSafe(pageUrl: string): URL | null {
  try {
    return new URL(pageUrl);
  } catch {
    return null;
  }
}

const PAYMENT_AUTOCOMPLETE = /\b(cc-number|cc-exp|cc-exp-month|cc-exp-year|cc-csc|cc-name)\b/i;
const AUTH_AUTOCOMPLETE = /\b(current-password|new-password|one-time-code)\b/i;
const CAREER_URL_REGEX = /\/(careers?|jobs?|apply|applications?|recruit(ing)?|positions?)\b/i;
const APPLY_CTA_REGEX =
  /\b(submit application|apply for this (job|role|position)|save and continue|next step)\b/i;
const RESUME_SIGNAL_REGEX = /\b(resume|curriculum vitae|cover letter|\bcv\b)\b/i;

const CAREER_CLUSTERS: Array<{ name: string; regex: RegExp }> = [
  {
    name: 'experience',
    regex: /\b(work experience|employment history|previous employer|current company|job title)\b/i,
  },
  {
    name: 'education',
    regex: /\b(education|university|college|school|degree|field of study|gpa)\b/i,
  },
  { name: 'profiles', regex: /\b(linkedin|github|portfolio|personal website)\b/i },
  {
    name: 'work_auth',
    regex:
      /\b(work authorization|authorized to work|right to work|visa sponsorship|require sponsorship|legally eligible)\b/i,
  },
  {
    name: 'compensation',
    regex:
      /\b(salary expectation|desired salary|desired pay|expected compensation|notice period|earliest start|date available)\b/i,
  },
  {
    name: 'eeo',
    regex:
      /\b(equal employment|voluntary self-identification|protected veteran|disability status)\b/i,
  },
];

export function detectAtsPlatform(document: Document, pageUrl: string): AtsPlatformId {
  const parsed = parseUrlSafe(pageUrl);
  for (const entry of ATS_PATTERNS) {
    if (parsed) {
      if (entry.searchParam && parsed.searchParams.has(entry.searchParam)) {
        return entry.platform;
      }
      if (hostMatchesSuffix(parsed.hostname, entry.hostSuffixes)) {
        const isTaleoHost =
          entry.platform === 'oracle' && hostMatchesSuffix(parsed.hostname, ['taleo.net']);
        if (!entry.pathRegex || isTaleoHost || entry.pathRegex.test(parsed.pathname)) {
          return entry.platform;
        }
      }
    }
    if (entry.domSelector && document.querySelector(entry.domSelector)) {
      return entry.platform;
    }
  }
  return 'generic';
}

const APPLICANT_CONTROL_SIGNAL_REGEX =
  /\b(first.?name|last.?name|full.?name|given.?name|family.?name|e-?mail|phone|mobile|street.?address|address.?line|postal|zip.?code|post.?code|resume|\bcv\b|cover.?letter|linkedin|github|portfolio|salary|desired.?pay|expected.?compensation|notice.?period|earliest.?start|date.?available|work.?authoriz|right\s+to\s+work|visa.?sponsor|protected.?veteran|disability)\b|^address$|^country$|^city$/i;

function isNonApplicationControl(el: Element, document: Document): boolean {
  return isNonApplicationChrome(el) || isSearchOrUiControl(el, document);
}

function hasApplicantControlSignal(controls: Element[], document: Document): boolean {
  return controls.some((el) => {
    const type = (el.getAttribute('type') || '').toLowerCase();
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    if (
      type === 'email' ||
      type === 'tel' ||
      /\b(given-name|family-name|name|email|tel|street-address|postal-code|country)\b/i.test(ac)
    ) {
      return true;
    }
    const id = el.getAttribute('id');
    const explicitLabel = id
      ? document.querySelector(`label[for="${escapeCssIdentifier(id, document)}"]`)?.textContent ||
        ''
      : '';
    const wrappingLabel = el.closest('label')?.textContent || '';
    const hint = `${el.getAttribute('name') || ''} ${el.getAttribute('id') || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''} ${explicitLabel} ${wrappingLabel}`;
    return APPLICANT_CONTROL_SIGNAL_REGEX.test(hint);
  });
}

function collectVisibleFormText(document: Document, candidateControls: Element[]): string {
  const formRoots = Array.from(document.querySelectorAll('form, [role="form"]')).filter(
    (formEl) =>
      !formEl.closest(NON_APP_CHROME_SELECTOR) && candidateControls.some((c) => formEl.contains(c)),
  );
  if (formRoots.length > 0) {
    return formRoots
      .map((el) => el.textContent || '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .slice(0, 20000);
  }
  return candidateControls
    .map((el) => el.closest('fieldset, [role="dialog"], section, div')?.textContent || '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 20000);
}

/**
 * Deterministic zero-token gate preventing autofill execution or API calls
 * on non-job forms (checkout, login, banking, newsletter, contact pages) under <all_urls>.
 */
export function detectJobApplicationForm(
  document: Document,
  pageUrl: string,
  options: FormGateOptions = {},
): JobFormGateResult {
  const atsPlatform = detectAtsPlatform(document, pageUrl);
  const reasons: string[] = [];

  const interactiveControls = Array.from(
    document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, [role="combobox"], [role="textbox"], [contenteditable="true"]',
    ),
  ).filter((el) => !isNonApplicationControl(el, document));

  if (interactiveControls.length === 0) {
    return {
      isJobApplicationForm: false,
      isAuthWall: false,
      score: 0,
      atsPlatform,
      reasons: ['No interactive form controls present on page'],
      manualOverride: options.manualOverride,
    };
  }

  // Gate 1: Hard negative exclusions (payment/checkout & authentication walls)
  const hasPasswordInput = interactiveControls.some((el) => {
    const type = (el.getAttribute('type') || '').toLowerCase();
    const ac = el.getAttribute('autocomplete') || '';
    return type === 'password' || AUTH_AUTOCOMPLETE.test(ac);
  });

  if (hasPasswordInput && interactiveControls.length <= 5) {
    return {
      isJobApplicationForm: false,
      isAuthWall: atsPlatform !== 'generic',
      score: 0,
      atsPlatform,
      reasons: [
        atsPlatform !== 'generic'
          ? `Detected ${atsPlatform} login/sign-in form; waiting for user authentication`
          : 'Excluded authentication/sign-in form',
      ],
      manualOverride: options.manualOverride,
    };
  }

  const hasPaymentToken = interactiveControls.some((el) => {
    const ac = el.getAttribute('autocomplete') || '';
    const hint = `${el.getAttribute('name') || ''} ${el.getAttribute('id') || ''} ${el.getAttribute('placeholder') || ''}`;
    return (
      PAYMENT_AUTOCOMPLETE.test(ac) ||
      /\b(card.?number|cvv|cvc|expir(y|ation)|billing.?zip)\b/i.test(hint)
    );
  });

  if (hasPaymentToken) {
    return {
      isJobApplicationForm: false,
      isAuthWall: false,
      score: 0,
      atsPlatform: 'generic',
      reasons: ['Excluded payment or checkout form'],
      manualOverride: options.manualOverride,
    };
  }

  if (options.manualOverride) {
    return {
      isJobApplicationForm: true,
      isAuthWall: false,
      score: 100,
      atsPlatform,
      reasons: ['Manually activated by user'],
      manualOverride: true,
    };
  }

  // Gate 2: Deterministic positive job-application signals
  let score = 0;

  if (atsPlatform !== 'generic') {
    score += 90;
    reasons.push(`Verified ATS platform fingerprint (${atsPlatform})`);
  }

  const fileInputs = Array.from(document.querySelectorAll('input[type="file"]'));
  const hasResumeUpload = fileInputs.some((input) => {
    const id = input.getAttribute('id');
    const explicitLabel = id
      ? document.querySelector(`label[for="${escapeCssIdentifier(id, document)}"]`)?.textContent ||
        ''
      : '';
    const uploadWrapper = input.closest(
      '[data-fabric-component="FileUpload"], fieldset, section, form, .field, .application-field',
    );
    const parentRowText =
      uploadWrapper?.getAttribute('data-fabric-component') === 'FileUpload'
        ? uploadWrapper.parentElement?.textContent || ''
        : '';
    const wrapperText =
      uploadWrapper?.textContent || input.closest('div, label')?.textContent || '';
    const combined = `${input.getAttribute('name') || ''} ${input.getAttribute('aria-label') || ''} ${explicitLabel} ${parentRowText} ${wrapperText}`;
    return RESUME_SIGNAL_REGEX.test(combined);
  });

  if (hasResumeUpload) {
    score += 50;
    reasons.push('Detected resume or cover letter upload control');
  }

  const formText = collectVisibleFormText(document, interactiveControls);
  const controlHints = interactiveControls
    .map(
      (el) =>
        `${el.getAttribute('name') || ''} ${el.getAttribute('id') || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('placeholder') || ''}`,
    )
    .join(' ');
  const combinedSignals = `${formText} ${controlHints}`;
  const hasApplicantControls =
    hasResumeUpload || hasApplicantControlSignal(interactiveControls, document);

  if (atsPlatform === 'generic' && !hasApplicantControls) {
    return {
      isJobApplicationForm: false,
      isAuthWall: false,
      score: 0,
      atsPlatform,
      reasons: ['No applicant-specific form fields detected (excluded search/filter controls)'],
    };
  }

  const matchedClusters = CAREER_CLUSTERS.filter((c) => c.regex.test(combinedSignals));
  if (matchedClusters.length > 0) {
    const clusterScore = Math.min(matchedClusters.length * 25, 50);
    score += clusterScore;
    reasons.push(`Matched career form clusters: ${matchedClusters.map((c) => c.name).join(', ')}`);
  }

  if (options.hasJobBreadcrumb && (atsPlatform !== 'generic' || interactiveControls.length >= 2)) {
    score += 25;
    reasons.push('Linked to active job posting breadcrumb');
  }

  const buttonsText = Array.from(
    document.querySelectorAll('button, input[type="submit"], a[role="button"]'),
  )
    .map((b) => (b.textContent || (b as HTMLInputElement).value || '').trim())
    .join(' ');

  if (CAREER_URL_REGEX.test(pageUrl) && APPLY_CTA_REGEX.test(buttonsText)) {
    score += 25;
    reasons.push('Career URL paired with job application submission action');
  }

  const isJobApplicationForm = score >= 60;
  return {
    isJobApplicationForm,
    isAuthWall: false,
    score: Math.min(score, 100),
    atsPlatform,
    reasons: reasons.length > 0 ? reasons : ['Insufficient job application form signals'],
  };
}
