import {
  NormalizedJob,
  RankingScoreBreakdown,
  SearchPreferences,
} from '@next-opportunity/shared-types';

/**
 * The result produced by a ranking provider for a single job.
 */
export interface RankingResult {
  /** Numeric score in the range [0.0, 1.0]. Higher is more relevant. */
  score: number;
  /** Action verdict: 'APPLY' | 'PRIORITIZE' | 'SKIP' */
  verdict?: 'APPLY' | 'PRIORITIZE' | 'SKIP' | string;
  /** Short human-readable explanation of the score. */
  explanation: string;
  /** Skills from the user's profile that matched the job. */
  matchedSkills: string[];
  /** Skills from the job that were not in the user's profile. */
  missingSkills: string[];
  /** Suggested markdown file name (e.g. "Global_Payments_Software_Engineer_PHP.md") */
  suggestedFilename?: string | null;
  /** Full Markdown Career Strategy Report when score >= 0.60 */
  reportMarkdown?: string | null;
  /** Cloud / local storage tracking coordinates */
  reportStorageProvider?: string | null;
  reportStorageKey?: string | null;
  reportWebViewUrl?: string | null;
  /** Mathematical breakdown across dimensions and user weights */
  breakdown?: RankingScoreBreakdown | null;
  /** Identifier for the ranking strategy and version used. */
  rankingVersion: string;
}

export interface CandidateRankingContext {
  userId?: string;
  name?: string | null;
  headline?: string | null;
  bio?: string | null;
  currentCompensation?: string | null;
  targetCompensation?: string | null;
  openToRelocation?: boolean;
  relocationLocations?: string[];
  needsVisaSponsorship?: boolean;
  targetWorkTypes?: string[];
  targetWorkModes?: string[];
  targetSeniority?: string[];
  targetLocations?: string[];
  targetTitles?: string[];
  cvText?: string | null;
  experienceNotes?: string[] | null;
  totalExperienceYears?: number;
  skillsWithYears?: { name: string; years?: number }[];
}

/**
 * Contract for ranking providers.
 * Implementations must:
 * - Return a score in [0.0, 1.0]
 * - Not call external AI services unless explicitly configured
 * - Not throw for valid input; prefer a low score with an explanation for unrankable jobs
 * - Not treat scores as probabilities of getting hired
 */
export abstract class RankingProvider {
  abstract rank(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): Promise<RankingResult>;
}
