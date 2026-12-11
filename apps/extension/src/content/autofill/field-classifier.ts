import type {
  ApplicationAnswerItem,
  AutofillProfileBundle,
  AutofillProposalItem,
  CanonicalFieldSlot,
  ConfidenceTier,
  ScannedFieldOption,
  ScannedFormField,
} from '@next-opportunity/shared-types';

const QUESTION_STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'what',
  'which',
  'who',
  'how',
  'when',
  'where',
  'why',
  'do',
  'does',
  'did',
  'have',
  'has',
  'had',
  'you',
  'your',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'with',
  'and',
  'or',
  'please',
  'share',
  'provide',
  'enter',
  'select',
  'this',
  'that',
  'will',
  'would',
  'can',
  'could',
  'if',
  'about',
]);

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

function tokenizeQuestion(questionText: string): Set<string> {
  const words = normalizeQuestionKey(questionText)
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !QUESTION_STOP_WORDS.has(w));
  return new Set(words);
}

export function matchSavedApplicationAnswer(
  field: ScannedFormField,
  savedAnswers?: ApplicationAnswerItem<Date | string>[],
): { answer: ApplicationAnswerItem<Date | string>; matchKind: 'exact' | 'similar' } | null {
  if (!savedAnswers || savedAnswers.length === 0) return null;
  if (
    field.safetyCategory === 'legal_declaration' ||
    field.safetyCategory === 'sensitive_blocked' ||
    field.controlKind === 'file'
  ) {
    return null;
  }

  const labelNorm = normalizeQuestionKey(field.label);
  const sectionNorm = field.sectionTitle
    ? normalizeQuestionKey(`${field.sectionTitle} ${field.label}`)
    : '';
  if (!labelNorm) return null;

  for (const ans of savedAnswers) {
    if (!ans.answerText?.trim()) continue;
    const target = ans.normalizedQuestion || normalizeQuestionKey(ans.questionText);
    if (target && (target === labelNorm || (sectionNorm && target === sectionNorm))) {
      return { answer: ans, matchKind: 'exact' };
    }
  }

  if (labelNorm.length < 16) return null;
  const labelTokens = tokenizeQuestion(field.label);
  if (labelTokens.size < 3) return null;

  let bestMatch: ApplicationAnswerItem<Date | string> | null = null;
  let bestScore = 0;

  for (const ans of savedAnswers) {
    if (!ans.answerText?.trim()) continue;
    const ansTokens = tokenizeQuestion(ans.questionText);
    if (ansTokens.size < 3) continue;
    let intersection = 0;
    for (const t of labelTokens) {
      if (ansTokens.has(t)) intersection++;
    }
    if (intersection < 3) continue;
    const union = labelTokens.size + ansTokens.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    if (jaccard >= 0.72 && jaccard > bestScore) {
      bestScore = jaccard;
      bestMatch = ans;
    }
  }

  return bestMatch ? { answer: bestMatch, matchKind: 'similar' } : null;
}

const COUNTRY_NAME_BY_CODE: Record<string, string> = {
  IN: 'India',
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  DE: 'Germany',
  AU: 'Australia',
  SG: 'Singapore',
  NL: 'Netherlands',
  FR: 'France',
};

const CURRENCY_ALIASES: Record<string, string[]> = {
  USD: ['usd', 'us dollar', 'united states dollar'],
  INR: ['inr', 'indian rupee'],
  EUR: ['eur', 'euro'],
  GBP: ['gbp', 'british pound', 'pound sterling'],
  SGD: ['sgd', 'singapore dollar'],
  AUD: ['aud', 'australian dollar'],
  CAD: ['cad', 'canadian dollar'],
};

const PERIOD_DISPLAY_BY_VALUE: Record<string, string> = {
  annual: 'Annually',
  monthly: 'Monthly',
  hourly: 'Hourly',
};

const AUTOCOMPLETE_SLOT_MAP: Record<string, CanonicalFieldSlot> = {
  'given-name': 'firstName',
  'additional-name': 'middleName',
  'family-name': 'lastName',
  name: 'fullName',
  nickname: 'preferredName',
  email: 'email',
  tel: 'mobilePhone',
  'tel-national': 'mobilePhone',
  'street-address': 'addressLine1',
  'address-line1': 'addressLine1',
  'address-line2': 'addressLine2',
  'address-level2': 'city',
  'address-level1': 'stateProvince',
  'postal-code': 'postalCode',
  country: 'country',
  'country-name': 'country',
};

const ATTRIBUTE_RULES: Array<{ slot: CanonicalFieldSlot; regex: RegExp; confidence: number }> = [
  {
    slot: 'firstName',
    regex: /\b(first[ _-]?name|given[ _-]?name|fname|legalNameSection_firstName)\b/i,
    confidence: 0.96,
  },
  {
    slot: 'middleName',
    regex: /\b(middle[ _-]?name|mname|legalNameSection_middleName)\b/i,
    confidence: 0.95,
  },
  {
    slot: 'lastName',
    regex: /\b(last[ _-]?name|family[ _-]?name|surname|lname|legalNameSection_lastName)\b/i,
    confidence: 0.96,
  },
  { slot: 'preferredName', regex: /\b(preferred[ _-]?name)\b/i, confidence: 0.92 },
  { slot: 'fullName', regex: /\b(full[ _-]?name|your name|candidate name)\b/i, confidence: 0.9 },
  { slot: 'email', regex: /\b(e-?mail|email[ _-]?address)\b/i, confidence: 0.98 },
  {
    slot: 'mobilePhone',
    regex: /\b(mobile|cell|phone[ _-]?number|telephone|tel|phone)\b/i,
    confidence: 0.93,
  },
  { slot: 'homePhone', regex: /\b(home[ _-]?phone|landline)\b/i, confidence: 0.94 },
  {
    slot: 'addressLine1',
    regex:
      /\b(address[ _-]?line[ _-]?1|street[ _-]?address|addressSection_addressLine1)\b|^address$/i,
    confidence: 0.94,
  },
  {
    slot: 'addressLine2',
    regex: /\b(address[ _-]?line[ _-]?2|apt|suite|unit|addressSection_addressLine2)\b/i,
    confidence: 0.94,
  },
  {
    slot: 'locationCombined',
    regex:
      /\b(current[ _-]?location|city[ _-]?and[ _-]?country|city,?\s*country|where[ _-]?are[ _-]?you[ _-]?located)\b/i,
    confidence: 0.93,
  },
  { slot: 'city', regex: /\b(city|town|addressSection_city)\b/i, confidence: 0.93 },
  {
    slot: 'stateProvince',
    regex: /\b(state|province|region|addressSection_countryRegion)\b/i,
    confidence: 0.91,
  },
  {
    slot: 'postalCode',
    regex: /\b(zip|postal[ _-]?code|pin[ _-]?code|postcode|addressSection_postalCode)\b/i,
    confidence: 0.95,
  },
  { slot: 'country', regex: /\b(country|countryDropdown)\b/i, confidence: 0.93 },
  { slot: 'linkedinUrl', regex: /\b(linkedin)\b/i, confidence: 0.97 },
  { slot: 'githubUrl', regex: /\b(github)\b/i, confidence: 0.97 },
  {
    slot: 'portfolioUrl',
    regex: /\b(portfolio|personal[ _-]?website|website|homepage)\b/i,
    confidence: 0.88,
  },
  {
    slot: 'currentTitle',
    regex: /\b(current[ _-]?(job[ _-]?)?title|current[ _-]?role)\b/i,
    confidence: 0.88,
  },
  {
    slot: 'currentCompany',
    regex: /\b(current[ _-]?company|current[ _-]?employer)\b/i,
    confidence: 0.88,
  },
  {
    slot: 'yearsOfExperience',
    regex:
      /\b(years?[ _-]?(of)?[ _-]?experience|experience[ _-]?in[ _-]?years|total[ _-]?experience)\b/i,
    confidence: 0.9,
  },
  { slot: 'noticePeriodDays', regex: /\b(notice[ _-]?period)\b/i, confidence: 0.92 },
  {
    slot: 'earliestStartDate',
    regex:
      /\b(earliest[ _-]?start|available[ _-]?start|start[ _-]?date|date[ _-]?available|available[ _-]?date)\b/i,
    confidence: 0.86,
  },
  { slot: 'salaryCurrency', regex: /\b(currency)\b/i, confidence: 0.9 },
  {
    slot: 'salaryFrequency',
    regex: /\b(frequency|pay[ _-]?period|compensation[ _-]?period)\b/i,
    confidence: 0.9,
  },
  {
    slot: 'salaryExpectation',
    regex:
      /\b(salary[ _-]?expectation|expected[ _-]?(salary|compensation|pay)|desired[ _-]?(salary|pay|compensation)|compensation[ _-]?expectation)\b/i,
    confidence: 0.9,
  },
  {
    slot: 'openToRelocation',
    regex: /\b(open to relocat|willing to relocate)\b/i,
    confidence: 0.9,
  },
  { slot: 'citizenship', regex: /\b(citizenship|nationality)\b/i, confidence: 0.89 },
  { slot: 'eeoGender', regex: /\b(gender|sex)\b/i, confidence: 0.94 },
  { slot: 'eeoVeteran', regex: /\b(veteran)\b/i, confidence: 0.94 },
  { slot: 'eeoDisability', regex: /\b(disability)\b/i, confidence: 0.94 },
];

export function classifyFieldSlot(field: ScannedFormField): {
  slot: CanonicalFieldSlot | null;
  confidence: number;
} {
  if (
    field.safetyCategory === 'sensitive_blocked' ||
    field.safetyCategory === 'legal_declaration'
  ) {
    return { slot: null, confidence: 0 };
  }

  if (field.controlKind === 'file') {
    const fileDesc = `${field.label} ${field.name || ''} ${field.id || ''} ${field.placeholder || ''}`;
    if (
      /\b(resume|curriculum vitae|\bcv\b|attachment|upload)\b/i.test(fileDesc) &&
      !/\b(cover[ _-]?letter|photo|transcript|id\s+card)\b/i.test(fileDesc)
    ) {
      return { slot: 'resumeFile', confidence: 0.96 };
    }
    return { slot: null, confidence: 0 };
  }

  // 1. WHATWG autocomplete attribute
  if (field.autocomplete) {
    const tokens = field.autocomplete.toLowerCase().trim().split(/\s+/);
    const lastToken = tokens[tokens.length - 1];
    if (lastToken && AUTOCOMPLETE_SLOT_MAP[lastToken]) {
      return { slot: AUTOCOMPLETE_SLOT_MAP[lastToken], confidence: 0.99 };
    }
  }

  // 2. Native input types
  if (field.controlKind === 'email') {
    return { slot: 'email', confidence: 0.98 };
  }

  // 3. Attribute + label + grouped section heuristic rules
  const descriptor = `${field.label} ${field.name || ''} ${field.id || ''} ${field.placeholder || ''}`;
  const sectionAndLabel = `${field.sectionTitle || ''} ${descriptor}`;

  // Ignore dial-code / salutation helper dropdowns so they never hijack phone or firstName slots
  if (
    /\b(phone\s+country\s+code|country\s+dial\s+code|dial\s+code|salutation)\b/i.test(descriptor) ||
    ((field.controlKind === 'select' || field.controlKind === 'custom_combobox') &&
      /\bcountry\s+code\b/i.test(descriptor))
  ) {
    return { slot: null, confidence: 0 };
  }

  // Evaluate compound work-authorization & sponsorship questions before short token rules like "country"
  if (/\b(right to work|work without (visa )?sponsorship)\b/i.test(descriptor)) {
    return { slot: 'workAuthorized', confidence: 0.94 };
  }
  if (
    /\b(require[ _-]?(visa[ _-]?)?sponsorship|need[ _-]?(visa[ _-]?)?sponsorship|visa[ _-]?sponsorship)\b/i.test(
      descriptor,
    )
  ) {
    return { slot: 'needsVisaSponsorship', confidence: 0.94 };
  }
  if (
    /\b(authorized to work|authorization to (legally )?work|legally (authorized|eligible) to work)\b/i.test(
      descriptor,
    )
  ) {
    return { slot: 'workAuthorized', confidence: 0.93 };
  }

  // Disambiguate grouped compensation sub-fields using sectionTitle ("current salary" vs "expected salary")
  if (/^\s*salary\s*$/i.test(field.label) || /\b(base salary|salary amount)\b/i.test(field.label)) {
    if (/\bcurrent\s+(salary|compensation|pay)\b/i.test(sectionAndLabel)) {
      return { slot: 'currentSalary', confidence: 0.91 };
    }
    if (/\b(expected|desired|target)\s+(salary|compensation|pay)\b/i.test(sectionAndLabel)) {
      return { slot: 'salaryExpectation', confidence: 0.91 };
    }
  }

  // Disambiguate home vs mobile phone first
  if (/\b(home[ _-]?phone|landline)\b/i.test(descriptor)) {
    return { slot: 'homePhone', confidence: 0.94 };
  }

  for (const rule of ATTRIBUTE_RULES) {
    if (rule.regex.test(descriptor)) {
      return { slot: rule.slot, confidence: rule.confidence };
    }
  }

  return { slot: null, confidence: 0 };
}

export function classifyScannedFields(fields: ScannedFormField[]): ScannedFormField[] {
  return fields.map((field) => {
    const { slot, confidence } = classifyFieldSlot(field);
    return {
      ...field,
      canonicalSlot: slot,
      identificationConfidence: confidence,
    };
  });
}

function formatCountryValue(codeOrName: string | null | undefined): string {
  if (!codeOrName) return '';
  const upper = codeOrName.trim().toUpperCase();
  return COUNTRY_NAME_BY_CODE[upper] || codeOrName.trim();
}

function computeYearsOfExperience(
  experiences: AutofillProfileBundle<Date | string>['experiences'],
): string | null {
  let totalMonths = 0;
  const now = Date.now();
  for (const exp of experiences) {
    if (exp.type && exp.type !== 'job' && exp.type !== 'contract') continue;
    if (!exp.startDate) continue;
    const startMs = new Date(exp.startDate).getTime();
    if (Number.isNaN(startMs)) continue;
    const endMs = exp.isCurrent || !exp.endDate ? now : new Date(exp.endDate).getTime();
    if (Number.isNaN(endMs) || endMs <= startMs) continue;
    totalMonths += (endMs - startMs) / (1000 * 60 * 60 * 24 * 30.4375);
  }
  if (totalMonths <= 0) return null;
  const years = Math.round((totalMonths / 12) * 10) / 10;
  return Number.isInteger(years) ? String(years) : years.toFixed(1);
}

function containsWordBoundaryToken(haystack: string, token: string): boolean {
  if (!haystack || !token) return false;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}([^\\p{L}\\p{N}]|$)`, 'iu').test(haystack);
}

function extractNumericAmount(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const numericMatch = /[\d,]+(?:\.\d+)?/.exec(raw);
  return numericMatch ? numericMatch[0].replace(/,/g, '') : null;
}

function alignProposedValueWithOptions(
  slot: CanonicalFieldSlot,
  rawVal: string,
  options?: ScannedFieldOption[],
): string {
  if (!options || options.length === 0) return rawVal;
  const norm = rawVal.trim().toLowerCase();
  if (!norm) return rawVal;

  const exact = options.find(
    (o) => o.value.trim().toLowerCase() === norm || o.label.trim().toLowerCase() === norm,
  );
  if (exact) return exact.label;

  if (slot === 'noticePeriodDays') {
    const days = parseInt(norm, 10);
    if (!Number.isNaN(days)) {
      if (days === 0) {
        const imm = options.find((o) => /\bimmediate/i.test(o.label));
        if (imm) return imm.label;
      }
      const exactDays = options.find((o) =>
        new RegExp(`\\b${days}\\s*days?\\b`, 'i').test(o.label),
      );
      if (exactDays) return exactDays.label;
    }
  }

  if (slot === 'salaryCurrency') {
    const aliases = CURRENCY_ALIASES[rawVal.trim().toUpperCase()] || [norm];
    const match = options.find((o) => {
      const hay = `${o.value} ${o.label}`.toLowerCase();
      return aliases.some((a) => containsWordBoundaryToken(hay, a));
    });
    if (match) return match.label;
  }

  if (slot === 'salaryFrequency') {
    const freqSynonyms =
      norm === 'annually' || norm === 'annual'
        ? ['annually', 'annual', 'yearly', 'per year', 'per annum']
        : norm === 'monthly'
          ? ['monthly', 'per month']
          : norm === 'hourly'
            ? ['hourly', 'per hour']
            : [norm];
    const match = options.find((o) =>
      freqSynonyms.some((s) => containsWordBoundaryToken(o.label.toLowerCase(), s)),
    );
    if (match) return match.label;
  }

  return rawVal;
}

function resolveSlotValue(
  slot: CanonicalFieldSlot,
  bundle: AutofillProfileBundle<Date | string>,
  fieldLabel = '',
  sectionTitle = '',
  controlKind?: ScannedFormField['controlKind'],
): { value: string; checked?: boolean; sourceLabel: string } | null {
  const ap = bundle.autofillProfile;
  const currentRole = bundle.experiences.find((e) => e.isCurrent) || bundle.experiences[0];
  const periodLabel = `${sectionTitle} ${fieldLabel}`.trim();

  switch (slot) {
    case 'firstName':
      return ap.firstName ? { value: ap.firstName, sourceLabel: 'Autofill Profile' } : null;
    case 'middleName':
      return ap.middleName ? { value: ap.middleName, sourceLabel: 'Autofill Profile' } : null;
    case 'lastName':
      return ap.lastName ? { value: ap.lastName, sourceLabel: 'Autofill Profile' } : null;
    case 'fullName': {
      const joined = `${ap.firstName} ${ap.lastName}`.trim() || bundle.fullName;
      return joined ? { value: joined, sourceLabel: 'Candidate Profile' } : null;
    }
    case 'preferredName':
      return ap.preferredName ? { value: ap.preferredName, sourceLabel: 'Autofill Profile' } : null;
    case 'email':
      return bundle.email ? { value: bundle.email, sourceLabel: 'Account Email' } : null;
    case 'mobilePhone':
      return ap.mobilePhone ? { value: ap.mobilePhone, sourceLabel: 'Autofill Profile' } : null;
    case 'homePhone':
      return ap.homePhone ? { value: ap.homePhone, sourceLabel: 'Autofill Profile' } : null;
    case 'addressLine1':
      return ap.addressLine1 ? { value: ap.addressLine1, sourceLabel: 'Autofill Profile' } : null;
    case 'addressLine2':
      return ap.addressLine2 ? { value: ap.addressLine2, sourceLabel: 'Autofill Profile' } : null;
    case 'city':
      return ap.city ? { value: ap.city, sourceLabel: 'Autofill Profile' } : null;
    case 'stateProvince':
      return ap.stateProvince ? { value: ap.stateProvince, sourceLabel: 'Autofill Profile' } : null;
    case 'postalCode':
      return ap.postalCode ? { value: ap.postalCode, sourceLabel: 'Autofill Profile' } : null;
    case 'country': {
      const country = formatCountryValue(ap.countryCode);
      return country ? { value: country, sourceLabel: 'Autofill Profile' } : null;
    }
    case 'locationCombined': {
      const country = formatCountryValue(ap.countryCode);
      const joined = [ap.city, country].filter(Boolean).join(', ');
      if (joined) return { value: joined, sourceLabel: 'Autofill Profile' };
      const fallbackLoc = bundle.targetLocations?.[0];
      return fallbackLoc ? { value: fallbackLoc, sourceLabel: 'Search Preferences' } : null;
    }
    case 'resumeFile': {
      const preferred =
        bundle.primaryResume ||
        (bundle.resumes && bundle.resumes[0]
          ? {
              id: bundle.resumes[0].id,
              fileName: bundle.resumes[0].fileName,
              mimeType: bundle.resumes[0].mimeType,
            }
          : null);
      return preferred ? { value: preferred.id, sourceLabel: `CV (${preferred.fileName})` } : null;
    }
    case 'linkedinUrl':
      return ap.linkedinUrl ? { value: ap.linkedinUrl, sourceLabel: 'Autofill Profile' } : null;
    case 'githubUrl':
      return ap.githubUrl ? { value: ap.githubUrl, sourceLabel: 'Autofill Profile' } : null;
    case 'portfolioUrl':
      return ap.portfolioUrl ? { value: ap.portfolioUrl, sourceLabel: 'Autofill Profile' } : null;
    case 'currentTitle':
      return currentRole?.title
        ? { value: currentRole.title, sourceLabel: 'Work Experience' }
        : null;
    case 'currentCompany':
      return currentRole?.company
        ? { value: currentRole.company, sourceLabel: 'Work Experience' }
        : null;
    case 'yearsOfExperience': {
      const yrs = computeYearsOfExperience(bundle.experiences);
      return yrs ? { value: yrs, sourceLabel: 'Work Experience' } : null;
    }
    case 'noticePeriodDays':
      return ap.noticePeriodDays !== null && ap.noticePeriodDays !== undefined
        ? { value: String(ap.noticePeriodDays), sourceLabel: 'Autofill Profile' }
        : null;
    case 'earliestStartDate':
      return ap.earliestStartDate
        ? {
            value: String(ap.earliestStartDate).slice(0, 10),
            sourceLabel: 'Autofill Profile',
          }
        : null;
    case 'currentSalary': {
      const numeric = extractNumericAmount(bundle.currentCompensation);
      return numeric ? { value: numeric, sourceLabel: 'Candidate Profile' } : null;
    }
    case 'salaryCurrency': {
      const cur = ap.salaryCurrency;
      return cur ? { value: cur.toUpperCase(), sourceLabel: 'Autofill Profile' } : null;
    }
    case 'salaryFrequency': {
      const rawPeriod = (ap.salaryPeriod || '').toLowerCase();
      const mapped = PERIOD_DISPLAY_BY_VALUE[rawPeriod] || rawPeriod;
      return mapped ? { value: mapped, sourceLabel: 'Autofill Profile' } : null;
    }
    case 'salaryExpectation': {
      if (ap.salaryExpectationMin || ap.salaryExpectationMax) {
        let val = ap.salaryExpectationMax ?? ap.salaryExpectationMin!;
        const period = (ap.salaryPeriod || 'annual').toLowerCase();
        if (/(per month|monthly|\/\s*mo)/i.test(periodLabel) && period === 'annual') {
          val = Math.round(val / 12);
        } else if (
          /(per annum|per year|annual|yearly|ctc)/i.test(periodLabel) &&
          period === 'monthly'
        ) {
          val = Math.round(val * 12);
        }
        return { value: String(val), sourceLabel: 'Autofill Profile' };
      }
      if (!bundle.targetCompensation) return null;
      if (controlKind === 'number') {
        const numeric = extractNumericAmount(bundle.targetCompensation);
        return numeric ? { value: numeric, sourceLabel: 'Candidate Profile' } : null;
      }
      return { value: bundle.targetCompensation, sourceLabel: 'Candidate Profile' };
    }
    case 'needsVisaSponsorship':
      return {
        value: bundle.needsVisaSponsorship ? 'Yes' : 'No',
        checked: bundle.needsVisaSponsorship,
        sourceLabel: 'Visa Preferences',
      };
    case 'workAuthorized': {
      const countryCode = ap.countryCode?.toUpperCase();
      const rule = countryCode ? ap.workAuthByCountry?.[countryCode] : undefined;
      if (rule) {
        return {
          value: rule.authorized ? 'Yes' : 'No',
          checked: rule.authorized,
          sourceLabel: `Work Auth (${countryCode})`,
        };
      }
      return null;
    }
    case 'openToRelocation':
      return {
        value: bundle.openToRelocation ? 'Yes' : 'No',
        checked: bundle.openToRelocation,
        sourceLabel: 'Relocation Preferences',
      };
    case 'citizenship':
      return bundle.citizenship
        ? { value: bundle.citizenship, sourceLabel: 'Candidate Profile' }
        : null;
    case 'eeoGender':
      return ap.eeoPreferences?.gender
        ? { value: ap.eeoPreferences.gender, sourceLabel: 'Saved EEO Preference' }
        : null;
    case 'eeoVeteran':
      return ap.eeoPreferences?.veteranStatus
        ? { value: ap.eeoPreferences.veteranStatus, sourceLabel: 'Saved EEO Preference' }
        : null;
    case 'eeoDisability':
      return ap.eeoPreferences?.disabilityStatus
        ? { value: ap.eeoPreferences.disabilityStatus, sourceLabel: 'Saved EEO Preference' }
        : null;
    default:
      return null;
  }
}

export function buildDeterministicProposals(
  classifiedFields: ScannedFormField[],
  bundle: AutofillProfileBundle<Date | string>,
): AutofillProposalItem[] {
  return classifiedFields.map((field) => {
    if (
      field.safetyCategory === 'legal_declaration' ||
      field.safetyCategory === 'sensitive_blocked'
    ) {
      return {
        fieldKey: field.fieldKey,
        frameId: field.frameId,
        label: field.label,
        controlKind: field.controlKind,
        sectionTitle: field.sectionTitle,
        required: field.required,
        canonicalSlot: null,
        safetyCategory: field.safetyCategory,
        proposedValue: '',
        confidenceTier: 'BLOCKED' as ConfidenceTier,
        sourceLabel:
          field.safetyCategory === 'legal_declaration'
            ? 'Manual review & signature required'
            : 'Sensitive field blocked from autofill',
        editable: false,
        selectedForFill: false,
        options: field.options,
        maxLength: field.maxLength ?? null,
      };
    }

    const resolvedOptions: ScannedFieldOption[] | undefined =
      field.canonicalSlot === 'resumeFile'
        ? bundle.resumes && bundle.resumes.length > 0
          ? bundle.resumes.map((r) => ({
              value: r.id,
              label: r.targetRole
                ? `${r.title} (${r.targetRole})${r.isPrimary ? ' [Primary]' : ''}`
                : `${r.fileName}${r.isPrimary ? ' [Primary]' : ''}`,
            }))
          : bundle.primaryResume
            ? [
                {
                  value: bundle.primaryResume.id,
                  label: `${bundle.primaryResume.fileName} [Primary]`,
                },
              ]
            : undefined
        : field.options;

    const resolved = field.canonicalSlot
      ? resolveSlotValue(
          field.canonicalSlot,
          bundle,
          field.label,
          field.sectionTitle || '',
          field.controlKind,
        )
      : null;
    if (!resolved) {
      const savedMatch = matchSavedApplicationAnswer(field, bundle.savedAnswers);
      if (savedMatch) {
        const alignedSaved = alignProposedValueWithOptions(
          field.canonicalSlot || ('text' as any),
          savedMatch.answer.answerText,
          resolvedOptions,
        );
        const normSaved = alignedSaved.trim().toLowerCase();
        const savedChecked =
          field.controlKind === 'checkbox'
            ? ['yes', 'true', '1', 'y'].includes(normSaved)
              ? true
              : ['no', 'false', '0', 'n'].includes(normSaved)
                ? false
                : undefined
            : undefined;
        const savedTier: ConfidenceTier = savedMatch.matchKind === 'exact' ? 'HIGH' : 'MEDIUM';
        return {
          fieldKey: field.fieldKey,
          frameId: field.frameId,
          label: field.label,
          controlKind: field.controlKind,
          sectionTitle: field.sectionTitle,
          required: field.required,
          canonicalSlot: field.canonicalSlot,
          safetyCategory: field.safetyCategory,
          proposedValue: alignedSaved,
          proposedChecked: savedChecked,
          confidenceTier: savedTier,
          sourceLabel:
            savedMatch.matchKind === 'exact' ? 'Saved Q&A Bank' : 'Saved Q&A (Similar — review)',
          suggestionOrigin: 'saved_answer',
          editable: true,
          selectedForFill: alignedSaved.trim().length > 0,
          options: resolvedOptions,
          maxLength: field.maxLength ?? null,
        };
      }

      return {
        fieldKey: field.fieldKey,
        frameId: field.frameId,
        label: field.label,
        controlKind: field.controlKind,
        sectionTitle: field.sectionTitle,
        required: field.required,
        canonicalSlot: field.canonicalSlot,
        safetyCategory: field.safetyCategory,
        proposedValue: '',
        confidenceTier: 'LOW' as ConfidenceTier,
        sourceLabel:
          field.safetyCategory === 'eeo_demographic'
            ? 'Optional EEO unset'
            : 'No saved profile data',
        editable: true,
        selectedForFill: false,
        options: resolvedOptions,
        maxLength: field.maxLength ?? null,
      };
    }

    const tier: ConfidenceTier = field.identificationConfidence >= 0.85 ? 'HIGH' : 'MEDIUM';
    const alignedValue =
      field.canonicalSlot && field.canonicalSlot !== 'resumeFile'
        ? alignProposedValueWithOptions(field.canonicalSlot, resolved.value, resolvedOptions)
        : resolved.value;

    return {
      fieldKey: field.fieldKey,
      frameId: field.frameId,
      label: field.label,
      controlKind: field.controlKind,
      sectionTitle: field.sectionTitle,
      required: field.required,
      canonicalSlot: field.canonicalSlot,
      safetyCategory: field.safetyCategory,
      proposedValue: alignedValue,
      proposedChecked: resolved.checked,
      confidenceTier: tier,
      sourceLabel: resolved.sourceLabel,
      suggestionOrigin: 'deterministic',
      editable: true,
      selectedForFill: tier === 'HIGH',
      options: resolvedOptions,
      maxLength: field.maxLength ?? null,
    };
  });
}
