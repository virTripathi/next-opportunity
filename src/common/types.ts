/**
 * Shared domain types used across modules.
 * Keep this file small — only genuine shared contracts belong here.
 */

export type WorkMode = 'remote' | 'hybrid' | 'onsite' | 'any';
export type Seniority = 'entry' | 'mid' | 'senior' | 'lead' | 'any';
export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'internship';

export type RunStatus = 'pending' | 'running' | 'completed' | 'partial' | 'failed';
export type SourceRunStatus = 'pending' | 'running' | 'completed' | 'failed';

/**
 * A normalized job record, produced by source connectors and consumed
 * by the jobs module. Null indicates genuinely unknown data.
 */
export interface NormalizedJob {
  sourceId: string;
  sourceJobId: string | null;
  canonicalUrl: string;
  company: string;
  title: string;
  description: string | null;
  location: string | null;
  workMode: WorkMode | null;
  employmentType: EmploymentType | null;
  seniority: Seniority | null;
  postedAt: Date | null;
}

/**
 * A job record as retrieved from the database.
 */
export interface JobRecord extends NormalizedJob {
  id: string;
  deduplicationKey: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Summary returned from a search run.
 */
export interface SearchRunSummary {
  searchRunId: string;
  status: RunStatus;
  totalDiscovered: number;
  totalNew: number;
  totalDuplicate: number;
  totalFailed: number;
  sourceResults: SourceRunSummary[];
}

export interface SourceRunSummary {
  sourceId: string;
  status: SourceRunStatus;
  discovered: number;
  newJobs: number;
  duplicates: number;
  errorMessage: string | null;
}
