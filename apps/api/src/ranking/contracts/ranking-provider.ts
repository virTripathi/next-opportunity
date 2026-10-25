import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';

/**
 * The result produced by a ranking provider for a single job.
 */
export interface RankingResult {
  /** Numeric score in the range [0.0, 1.0]. Higher is more relevant. */
  score: number;
  /** Short human-readable explanation of the score. */
  explanation: string;
  /** Skills from the user's profile that matched the job. */
  matchedSkills: string[];
  /** Skills from the job that were not in the user's profile. */
  missingSkills: string[];
  /** Identifier for the ranking strategy and version used. */
  rankingVersion: string;
}

export interface CandidateRankingContext {
  userId?: string;
  headline?: string | null;
  bio?: string | null;
  cvText?: string | null;
  experienceNotes?: string[] | null;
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
    preferences: StoredPreferences,
    candidateContext?: CandidateRankingContext,
  ): Promise<RankingResult>;
}
