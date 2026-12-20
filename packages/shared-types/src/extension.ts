/**
 * Extension-specific types and DTO contracts shared between apps/extension and apps/api.
 */

import { MissedJobDomSnapshot } from './switch';
import { JobReportData } from './jobs';
import type { JobFeasibilityAssessment } from './locations';
import type { ByokCredentials, ByokProvider, ByokVaultMode, EncryptedByokVault } from './byok';
import type { OnboardingReadiness } from './profile';

export type ExtractorSource = 'json-ld' | 'adapter' | 'heuristic' | 'manual';

export interface ExtractedJobData {
  sourceJobId?: string | null;
  canonicalUrl: string;
  applyUrl?: string | null;
  title: string;
  company: string;
  description?: string | null;
  location?: string | null;
  workMode?: string | null;
  employmentType?: string | null;
  seniority?: string | null;
  rawSalary?: string | null;
  postedAt?: string | null;
  confidence: number;
  extractor: ExtractorSource;
  tags?: string[];
}

export interface ExtensionJobDetectionResult {
  isJobPage: boolean;
  confidence: number;
  job?: ExtractedJobData | null;
  reasons: string[];
}

export interface ExtensionIngestPayload {
  sourceJobId?: string | null;
  canonicalUrl: string;
  applyUrl?: string | null;
  title: string;
  company: string;
  description?: string | null;
  location?: string | null;
  workMode?: string | null;
  employmentType?: string | null;
  seniority?: string | null;
  rawSalary?: string | null;
  postedAt?: string | null;
  forceRerank?: boolean;
}

export interface ExtensionIngestResponse {
  success: boolean;
  job: {
    id: string;
    title: string;
    company: string;
    canonicalUrl: string;
    applyUrl?: string | null;
    ownerUserId: string;
    isNew: boolean;
  };
  ranking?: {
    score: number;
    verdict?: string | null;
    explanation: string;
    matchedSkills: string[];
    missingSkills: string[];
    reportData?: JobReportData | null;
    feasibility?: JobFeasibilityAssessment | null;
    rankingVersion: string;
  } | null;
  message?: string;
  rankingError?: string | null;
  quotaExceeded?: boolean;
  quotaResetAt?: string | null;
}

export interface MissedJobPayload {
  url: string;
  title?: string;
  message?: string;
  domSnapshot?: MissedJobDomSnapshot | string;
  metadata?: Record<string, unknown>;
}

export interface JobFeedbackPayload {
  jobId: string;
  feedback: string;
  pageMarkdown: string;
  domSnapshot?: MissedJobDomSnapshot | string;
}

export type ExtensionByokSyncPayload =
  | {
      mode: 'device';
      credentials: ByokCredentials;
    }
  | {
      mode: 'passphrase';
      vault: EncryptedByokVault;
    };

export interface ExtensionByokStatusSummary {
  unlocked: boolean;
  hasVault: boolean;
  mode?: ByokVaultMode;
  provider?: ByokProvider;
  model?: string;
}

export interface ExtensionReadinessStatus {
  authenticated: boolean;
  user: { id: string; email: string } | null;
  readiness: OnboardingReadiness | null;
  byok: ExtensionByokStatusSummary;
}
