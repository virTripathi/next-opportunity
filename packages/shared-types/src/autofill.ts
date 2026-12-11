import type { CandidateExperience } from './profile';

export type CanonicalFieldSlot =
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'fullName'
  | 'preferredName'
  | 'email'
  | 'mobilePhone'
  | 'homePhone'
  | 'addressLine1'
  | 'addressLine2'
  | 'city'
  | 'stateProvince'
  | 'postalCode'
  | 'country'
  | 'linkedinUrl'
  | 'githubUrl'
  | 'portfolioUrl'
  | 'currentTitle'
  | 'currentCompany'
  | 'yearsOfExperience'
  | 'noticePeriodDays'
  | 'earliestStartDate'
  | 'currentSalary'
  | 'salaryExpectation'
  | 'salaryCurrency'
  | 'salaryFrequency'
  | 'locationCombined'
  | 'resumeFile'
  | 'needsVisaSponsorship'
  | 'workAuthorized'
  | 'openToRelocation'
  | 'citizenship'
  | 'eeoGender'
  | 'eeoVeteran'
  | 'eeoDisability';

export type FieldSafetyCategory =
  'standard' | 'eeo_demographic' | 'legal_declaration' | 'sensitive_blocked';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW' | 'BLOCKED';

export type AutofillSuggestionOrigin = 'deterministic' | 'saved_answer' | 'ai_draft' | 'user';

export type LanguageProficiency = 'native' | 'fluent' | 'professional' | 'intermediate' | 'basic';

export type SalaryPeriod = 'annual' | 'monthly' | 'hourly';

export type PreferredDocFormat = 'pdf' | 'docx';

export interface WorkAuthorizationRule {
  authorized: boolean;
  requiresSponsorship: boolean;
}

export interface OptionalEeoPreferences {
  gender?: string | null;
  veteranStatus?: string | null;
  disabilityStatus?: string | null;
}

export interface CandidateAutofillProfileData<TDate = Date | string> {
  userId?: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  preferredName?: string | null;
  mobilePhone?: string | null;
  homePhone?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  stateProvince?: string | null;
  postalCode?: string | null;
  countryCode?: string | null;
  linkedinUrl?: string | null;
  githubUrl?: string | null;
  portfolioUrl?: string | null;
  noticePeriodDays?: number | null;
  earliestStartDate?: TDate | null;
  salaryExpectationMin?: number | null;
  salaryExpectationMax?: number | null;
  salaryCurrency?: string | null;
  salaryPeriod?: SalaryPeriod | string | null;
  workAuthByCountry?: Record<string, WorkAuthorizationRule>;
  eeoPreferences?: OptionalEeoPreferences | null;
  preferredDocFormat?: PreferredDocFormat | string;
  updatedAt?: TDate;
}

export interface CandidateEducationItem<TDate = Date | string> {
  id?: string;
  userId?: string;
  institution: string;
  degree?: string | null;
  fieldOfStudy?: string | null;
  gpa?: string | null;
  startDate?: TDate | null;
  endDate?: TDate | null;
  isCurrent?: boolean;
  displayOrder?: number;
}

export interface CandidateCertificationItem<TDate = Date | string> {
  id?: string;
  userId?: string;
  name: string;
  authority?: string | null;
  credentialId?: string | null;
  issueDate?: TDate | null;
  expiryDate?: TDate | null;
  credentialUrl?: string | null;
}

export interface CandidateLanguageItem {
  id?: string;
  userId?: string;
  language: string;
  proficiency: LanguageProficiency | string;
}

export interface AutofillResumeItem<TDate = Date | string> {
  id: string;
  title: string;
  targetRole?: string | null;
  fileName: string;
  mimeType: string;
  isPrimary: boolean;
  updatedAt?: TDate;
}

export interface ApplicationAnswerItem<TDate = Date | string> {
  id: string;
  userId: string;
  normalizedQuestion: string;
  questionText: string;
  canonicalSlot?: CanonicalFieldSlot | string | null;
  answerText: string;
  answerFormat?: string;
  source?: string;
  jobTitle?: string | null;
  company?: string | null;
  usageCount: number;
  lastUsedAt?: TDate;
  createdAt?: TDate;
  updatedAt?: TDate;
}

export interface AutofillProfileBundle<TDate = Date | string> {
  email: string | null;
  fullName: string;
  headline?: string | null;
  citizenship?: string | null;
  openToRelocation: boolean;
  needsVisaSponsorship: boolean;
  currentCompensation?: string | null;
  targetCompensation?: string | null;
  targetLocations?: string[];
  autofillProfile: CandidateAutofillProfileData<TDate>;
  educations: CandidateEducationItem<TDate>[];
  certifications: CandidateCertificationItem<TDate>[];
  languages: CandidateLanguageItem[];
  experiences: CandidateExperience<TDate>[];
  primaryResume: {
    id: string;
    fileName: string;
    mimeType: string;
  } | null;
  resumes?: AutofillResumeItem<TDate>[];
  savedAnswers?: ApplicationAnswerItem<TDate>[];
}

export type AtsPlatformId =
  | 'workday'
  | 'greenhouse'
  | 'bamboohr'
  | 'zohorecruit'
  | 'manatal'
  | 'lever'
  | 'ashby'
  | 'icims'
  | 'smartrecruiters'
  | 'oracle'
  | 'successfactors'
  | 'generic';

export interface JobFormGateResult {
  isJobApplicationForm: boolean;
  isAuthWall: boolean;
  score: number;
  atsPlatform: AtsPlatformId;
  reasons: string[];
  manualOverride?: boolean;
}

export type ScannedControlKind =
  | 'text'
  | 'textarea'
  | 'email'
  | 'tel'
  | 'number'
  | 'date'
  | 'select'
  | 'radio'
  | 'checkbox'
  | 'file'
  | 'custom_combobox';

export interface ScannedFieldOption {
  value: string;
  label: string;
}

export interface ScannedFormField {
  fieldKey: string;
  frameId: number;
  tagName: string;
  controlKind: ScannedControlKind;
  inputType: string;
  name?: string;
  id?: string;
  autocomplete?: string;
  label: string;
  placeholder?: string;
  sectionTitle?: string;
  required: boolean;
  currentValue: string;
  checked?: boolean;
  options?: ScannedFieldOption[];
  maxLength?: number | null;
  canonicalSlot: CanonicalFieldSlot | null;
  identificationConfidence: number;
  safetyCategory: FieldSafetyCategory;
}

export interface AutofillProposalItem {
  fieldKey: string;
  frameId: number;
  label: string;
  controlKind: ScannedControlKind;
  sectionTitle?: string;
  required: boolean;
  canonicalSlot: CanonicalFieldSlot | null;
  safetyCategory: FieldSafetyCategory;
  proposedValue: string;
  proposedChecked?: boolean;
  confidenceTier: ConfidenceTier;
  sourceLabel: string;
  suggestionOrigin?: AutofillSuggestionOrigin;
  aiReason?: string;
  editable: boolean;
  selectedForFill: boolean;
  options?: ScannedFieldOption[];
  maxLength?: number | null;
}

export interface AiSuggestFieldInput {
  fieldKey: string;
  label: string;
  sectionTitle?: string;
  controlKind: ScannedControlKind;
  required?: boolean;
  placeholder?: string;
  maxLength?: number | null;
  options?: ScannedFieldOption[];
  currentValue?: string;
}

export interface AiSuggestJobContext {
  title?: string;
  company?: string;
  url?: string;
  description?: string;
  atsPlatform?: AtsPlatformId;
}

export interface AiSuggestRequest {
  fields: AiSuggestFieldInput[];
  jobContext?: AiSuggestJobContext;
  resumeId?: string;
}

export interface AiSuggestedFieldResult {
  fieldKey: string;
  status: 'answered' | 'abstain';
  value: string;
  confidence: 'HIGH' | 'MEDIUM';
  reason: string;
}

export interface AiSuggestResponse {
  suggestions: AiSuggestedFieldResult[];
  provider: string;
  model: string;
}

export interface PendingSubmittedAnswerCandidate {
  fieldKey: string;
  questionText: string;
  answerText: string;
  canonicalSlot?: CanonicalFieldSlot | null;
  controlKind: ScannedControlKind;
  source: 'ai_draft' | 'manual' | 'saved_answer';
}

export interface PendingSubmitSavePayload {
  answers: PendingSubmittedAnswerCandidate[];
  jobUrl?: string;
  jobTitle?: string;
  company?: string;
  capturedAt: number;
}

export interface BatchSaveApplicationAnswersInput {
  answers: Array<{
    questionText: string;
    answerText: string;
    canonicalSlot?: string | null;
    answerFormat?: string;
    source?: 'ai_draft' | 'manual' | 'saved_answer';
  }>;
  jobUrl?: string;
  jobTitle?: string;
  company?: string;
}

export interface FillFieldInstruction {
  fieldKey: string;
  frameId: number;
  controlKind: ScannedControlKind;
  safetyCategory: FieldSafetyCategory;
  value: string;
  checked?: boolean;
  documentId?: string;
  filePayload?: {
    fileName: string;
    mimeType: string;
    base64: string;
  };
}

export interface FillFieldOutcome {
  fieldKey: string;
  label: string;
  status: 'filled' | 'skipped' | 'failed';
  reason?: string;
}

export interface FillExecutionReport {
  filled: FillFieldOutcome[];
  skipped: FillFieldOutcome[];
  failed: FillFieldOutcome[];
}

export interface JobContextBreadcrumb {
  title: string;
  company: string;
  canonicalUrl: string;
  applyUrl?: string | null;
  description?: string | null;
  capturedAt: number;
}
