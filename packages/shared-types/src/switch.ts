/**
 * Switch Agent contracts, payloads, and DTOs shared across Next Opportunity,
 * Chrome Extension, and the Next-Opportunity-Switch automation agent.
 */

import { ExtractedJobData } from './extension';

export interface MissedJobDomSnapshot {
  htmlSnippet: string;
  pageTitle?: string;
  pageUrl: string;
  detectedHeadings: string[];
  jsonLdScripts?: string[];
  capturedAt: string;
  metaTags?: Record<string, string>;
}

export type SwitchWorkflowType = 'AUTO_PR_PARSER' | 'FEEDBACK_TRIAGE' | 'SRE_HEALTH_CHECK';

export type SwitchWorkflowStatus =
  | 'QUEUED'
  | 'ANALYZING'
  | 'EXECUTING'
  | 'WAITING_APPROVAL'
  | 'COMPLETED'
  | 'FAILED';

export interface SwitchParserJobRequest {
  id: string;
  url: string;
  domain: string;
  domSnapshot: MissedJobDomSnapshot | string;
  userNote?: string;
  reportedBy?: string;
  slackChannelId?: string;
  slackThreadTs?: string;
}

export interface SwitchParserJobResult {
  jobId: string;
  domain: string;
  status: 'SUCCESS' | 'TESTS_FAILED' | 'ERROR';
  generatedFiles: {
    extractorPath: string;
    specPath: string;
  };
  sampleExtractedData?: ExtractedJobData;
  testOutput?: string;
  gitBranch?: string;
  pullRequestUrl?: string;
  confidence: number;
  errorMessage?: string;
}

export type FeedbackTriageCategory =
  | 'ONTOLOGY_GAP'
  | 'PARSER_TRUNCATION'
  | 'LLM_SCORING_BIAS'
  | 'USER_MISUNDERSTANDING';

export interface SwitchFeedbackTriageRequest {
  jobId: string;
  userId: string;
  userEmail?: string;
  jobTitle: string;
  company: string;
  jobUrl: string;
  originalScore: number;
  matchedSkills?: string[];
  missingSkills?: string[];
  userFeedback: string;
  pageMarkdown: string;
  slackChannelId?: string;
  slackThreadTs?: string;
}

export interface SwitchFeedbackTriageResult {
  jobId: string;
  category: FeedbackTriageCategory;
  rootCause: string;
  suggestedAction: 'UPDATE_SKILL_SYNONYMS' | 'PATCH_PARSER' | 'EXPLAIN_TO_USER' | 'NOOP';
  actionSummary: string;
  confidence: number;
  slackThreadTs?: string;
}

