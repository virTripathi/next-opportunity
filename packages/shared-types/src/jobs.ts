import { WorkMode, Seniority, EmploymentType } from './profile';
import type { JobFeasibilityAssessment, LocationOption } from './locations';

export type RunStatus = 'pending' | 'running' | 'completed' | 'partial' | 'failed';
export type SourceRunStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface NormalizedJob<TDate = Date | string> {
  sourceId: string;
  sourceJobId: string | null;
  canonicalUrl: string;
  applyUrl?: string | null;
  rawSalary?: string | null;
  ownerUserId?: string | null;
  company: string;
  title: string;
  description: string | null;
  location: string | null;
  workMode: WorkMode | string | null;
  employmentType: EmploymentType | string | null;
  seniority: Seniority | string | null;
  postedAt: TDate | null;
}

export interface JobRecord<TDate = Date | string> extends NormalizedJob<TDate> {
  id: string;
  deduplicationKey: string;
  firstSeenAt: TDate;
  lastSeenAt: TDate;
  createdAt: TDate;
  updatedAt: TDate;
}

export interface RankingWeights {
  experience: number;
  skills: number;
  title: number;
  workMode: number;
  compensation: number;
}

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  experience: 0.25,
  skills: 0.4,
  title: 0.2,
  workMode: 0.1,
  compensation: 0.05,
};

export interface RankingScoreBreakdown {
  experienceScore: number | null;
  skillsScore: number | null;
  titleScore: number | null;
  workModeScore: number | null;
  compensationScore: number | null;
  unknownDimensions?: Array<keyof RankingWeights>;
  locationPenalty?: number;
  sponsorshipPenalty?: number;
  appliedWeights: RankingWeights;
}

export interface JobReportBlocker {
  label: string;
  detail: string;
  severity: 'high' | 'medium';
}

export interface JobReportDimension {
  name: string;
  score: number;
  summary: string;
}

export interface JobReportRoleOverview {
  summary: string;
  location?: string | null;
  workArrangement?: string | null;
  compensation?: string | null;
}

export interface JobReportData {
  headline: string;
  blockers?: JobReportBlocker[];
  roleOverview: JobReportRoleOverview;
  dimensions: JobReportDimension[];
  strongestMatches: string[];
  gapsAndRisks: string[];
  compensationTakeaway?: string | null;
  talkingPoints: string[];
  nextSteps: string[];
}

export interface RankedJobRecord<TDate = Date | string> {
  id: string;
  jobId: string;
  userId: string | null;
  score: number;
  coarseScore: number | null;
  explanation: string;
  matchedSkills: string[];
  missingSkills: string[];
  rankingVersion: string;
  verdict?: string | null;
  reportData?: JobReportData | null;
  breakdown?: RankingScoreBreakdown | null;
  feasibility?: JobFeasibilityAssessment | null;
  cached?: boolean;
  scoredAt: TDate;
  job: JobRecord<TDate>;
}

export interface RankedJobsPage<TDate = Date | string> {
  items: RankedJobRecord<TDate>[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export const RANKED_WORK_MODES = ['remote', 'hybrid', 'onsite'] as const;
export type RankedWorkMode = (typeof RANKED_WORK_MODES)[number];

export const RANKED_SENIORITY_LEVELS = ['entry', 'mid', 'senior', 'lead'] as const;
export type RankedSeniorityLevel = (typeof RANKED_SENIORITY_LEVELS)[number];

export const POSTED_WITHIN_WINDOWS = ['24h', '7d', '30d'] as const;
export type PostedWithinWindow = (typeof POSTED_WITHIN_WINDOWS)[number];

export const CONFIRMED_SPONSORSHIP_STATUSES = [
  'verified_active',
  'verified_historical',
  'jd_confirmed',
] as const;

export interface RankedJobsFilters {
  minScore?: number;
  workModes?: RankedWorkMode[];
  seniority?: RankedSeniorityLevel[];
  postedWithin?: PostedWithinWindow;
  confirmedSponsorOnly?: boolean;
}

export interface RankedJobsFacets {
  total: number;
  minScore: Record<'0.6' | '0.7' | '0.8' | '0.9', number>;
  workModes: Record<RankedWorkMode, number>;
  seniority: Record<RankedSeniorityLevel, number>;
  postedWithin: Record<PostedWithinWindow, number>;
  confirmedSponsor: number;
}

export interface SearchRunSummary {
  searchRunId: string;
  status: RunStatus | string;
  totalDiscovered: number;
  totalNew: number;
  totalDuplicate: number;
  totalFailed: number;
  sourceResults: SourceRunSummary[];
}

export interface SourceRunSummary {
  sourceId: string;
  status: SourceRunStatus | string;
  discovered: number;
  newJobs: number;
  duplicates: number;
  errorMessage?: string | null;
}

export interface SearchPreferences<TDate = Date | string> {
  id: string;
  userId?: string | null;
  name: string;
  targetTitles: string[];
  skills: string[];
  locations: string[];
  preferredLocations?: LocationOption[];
  authorizedCountries?: string[];
  workModes: (WorkMode | string)[];
  seniority: (Seniority | string)[];
  excludedCompanies: string[];
  excludedKeywords: string[];
  rankingWeights?: RankingWeights;
  createdAt?: TDate;
  updatedAt?: TDate;
}

export type ApplicationStatus =
  'VIEWED' | 'SAVED' | 'APPLIED' | 'INTERVIEWING' | 'OFFERED' | 'REJECTED';

export interface JobTranslationResponse {
  jobId: string;
  targetLang: string;
  detectedLanguage: string | null;
  translatedDescription: string;
  cached: boolean;
  provider: string;
  model: string;
}

export interface JobNoteRecord<TDate = Date | string> {
  id: string;
  userId: string;
  jobId: string;
  content: string;
  createdAt: TDate;
  updatedAt: TDate;
}

export interface CreateJobNoteDto {
  content: string;
}

export interface UpdateJobNoteDto {
  content: string;
}

export type TailoredDocumentKind = 'cover_letter' | 'tailored_resume';

export interface TailoredCoverLetterResponse<TDate = Date | string> {
  id?: string;
  jobId: string;
  language: 'en';
  subjectLine: string | null;
  contentMarkdown: string;
  groundedHighlights: string[];
  provider: string;
  model: string;
  cached: boolean;
  updatedAt?: TDate;
}

export interface TailoredResumeExperienceItem {
  title: string;
  company?: string | null;
  period?: string | null;
  location?: string | null;
  bullets: string[];
}

export interface TailoredResumeProjectItem {
  name: string;
  techStack?: string | null;
  url?: string | null;
  bullets: string[];
}

export interface TailoredResumeResponse<TDate = Date | string> {
  id?: string;
  jobId: string;
  language: 'en';
  candidateName: string;
  contactLine: string | null;
  targetTitle: string;
  professionalSummary: string;
  highlightedSkills: string[];
  tailoredExperiences: TailoredResumeExperienceItem[];
  openSource?: TailoredResumeProjectItem[];
  projects?: TailoredResumeProjectItem[];
  education: string[];
  certifications: string[];
  languages?: string[];
  gapsNotClaimed: string[];
  contentMarkdown: string;
  provider: string;
  model: string;
  cached: boolean;
  updatedAt?: TDate;
}

export interface JobDetailResponse<TDate = Date | string> {
  job: JobRecord<TDate>;
  ranking: RankedJobRecord<TDate> | null;
  application: JobApplicationRecord<TDate> | null;
  notes?: JobNoteRecord<TDate>[];
  cachedTranslation?: JobTranslationResponse | null;
  tailoredDocuments?: {
    coverLetter: TailoredCoverLetterResponse<TDate> | null;
    tailoredResume: TailoredResumeResponse<TDate> | null;
  };
}

export interface JobApplicationRecord<TDate = Date | string> {
  id: string;
  userId: string;
  jobId: string;
  status: ApplicationStatus;
  appliedAt: TDate | null;
  notes: string | null;
  notesList?: JobNoteRecord<TDate>[];
  createdAt: TDate;
  updatedAt: TDate;
  job: JobRecord<TDate>;
}

export interface TrackApplicationDto {
  jobId: string;
  status?: ApplicationStatus;
  notes?: string;
  appliedAt?: string | Date;
}

export interface UpdateApplicationDto {
  status?: ApplicationStatus;
  notes?: string;
  appliedAt?: string | Date;
}

export interface TailoredPitchResponse {
  jobId: string;
  pitchMarkdown: string;
  keyStrengths: string[];
  provider?: string;
  model?: string;
  cached?: boolean;
}
