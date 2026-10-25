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
 * A ranked job score record joined with its full job details.
 */
export interface RankedJobRecord {
  id: string;
  jobId: string;
  userId: string | null;
  score: number;
  coarseScore: number | null;
  explanation: string;
  matchedSkills: string[];
  missingSkills: string[];
  rankingVersion: string;
  scoredAt: Date;
  job: JobRecord;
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

// ---------------------------------------------------------------------------
// Unified API Response Contracts (Success & Error Symmetry)
// ---------------------------------------------------------------------------

/**
 * Standard validation issue representation.
 */
export interface ApiValidationIssue {
  path: string;
  message: string;
  code?: string;
}

/**
 * Standard API metadata for pagination, counts, filtering, etc.
 */
export interface ApiMeta {
  total?: number;
  limit?: number;
  offset?: number;
  hasMore?: boolean;
  [key: string]: unknown;
}

/**
 * Base properties present in every HTTP response envelope.
 */
export interface BaseApiResponse {
  /** Indicates whether the operation succeeded (true for 2xx, false for 4xx/5xx). */
  success: boolean;

  /** HTTP status code matching the response header. */
  statusCode: number;

  /** Correlated trace ID for end-to-end distributed tracing. */
  traceId: string | null;

  /** ISO 8601 UTC timestamp of response generation. */
  timestamp: string;
}

/**
 * Successful API response envelope.
 */
export interface ApiSuccessResponse<T = unknown> extends BaseApiResponse {
  success: true;
  data: T;
  message?: string;
  meta?: ApiMeta;
}

/**
 * Failed API response envelope.
 */
export interface ApiErrorResponse extends BaseApiResponse {
  success: false;
  data: null;
  error: string;
  message: string;
  issues?: ApiValidationIssue[];
}

/**
 * Single unified API response contract adhering to discriminated union on `success`.
 */
export type ApiResponse<T = unknown> = ApiSuccessResponse<T> | ApiErrorResponse;
