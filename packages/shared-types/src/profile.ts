import type { UserDocument } from './documents';
import type { LocationOption } from './locations';

export type WorkMode = 'remote' | 'hybrid' | 'onsite' | 'any';
export type Seniority = 'entry' | 'mid' | 'senior' | 'lead' | 'any';
export type EmploymentType = 'full_time' | 'part_time' | 'b2b' | 'contract' | 'internship';

export interface CandidateSkill {
  name: string;
  category?:
    'language' | 'framework' | 'database' | 'cloud_devops' | 'architecture' | 'tools' | 'other';
  years?: number;
  contextSnippet?: string;
}

export interface CandidateExperience<TDate = Date | string> {
  id?: string;
  userId?: string;
  type?: 'job' | 'project' | 'contract' | 'open_source' | string;
  title: string;
  company?: string | null;
  location?: string | null;
  workMode?: WorkMode | string | null;
  employmentType?: EmploymentType | string | null;
  startDate?: TDate | null;
  endDate?: TDate | null;
  isCurrent?: boolean;
  summary?: string | null;
  skills?: string[];
  notes?: string | null;
  projectUrl?: string | null;
  displayOrder?: number;
}

export interface CandidateProfile<TDate = Date | string> {
  id?: string;
  userId?: string | null;
  name: string;
  email?: string | null;
  headline?: string | null;
  bio?: string | null;
  openToRelocation?: boolean;
  relocationLocations?: string[];
  needsVisaSponsorship?: boolean;
  citizenship?: string | null;
  authorizedCountries?: string[];
  preferredLocations?: LocationOption[];
  targetWorkTypes?: (EmploymentType | string)[];
  targetWorkModes?: (WorkMode | string)[];
  targetSeniority?: (Seniority | string)[];
  targetLocations?: string[];
  targetTitles?: string[];
  skills?: CandidateSkill[];
  excludedCompanies?: string[];
  excludedKeywords?: string[];
  currentCompensation?: string | null;
  targetCompensation?: string | null;
  experiences?: CandidateExperience<TDate>[];
  documents?: UserDocument<TDate>[];
  createdAt?: TDate;
  updatedAt?: TDate;
}

export interface OnboardingReadiness {
  hasProfileCriteria: boolean;
  hasCvDocument: boolean;
  skillsCount: number;
  targetTitlesCount: number;
  freeCvExtractionAvailable: boolean;
  serverLlmConfigured: boolean;
  serverFallbackRanking: boolean;
}
