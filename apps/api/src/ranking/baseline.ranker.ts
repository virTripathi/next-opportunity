import { Injectable, Optional } from '@nestjs/common';
import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import {
  CandidateRankingContext,
  RankingProvider,
  RankingResult,
} from './contracts/ranking-provider';
import { DeterministicScorerService } from './funnel/deterministic-scorer.service';
import { resolveRankingVerdict } from './verdict.util';

/**
 * BaselineRanker — deterministic, no external calls, no API key required.
 * Evaluates candidate-job fit using user-configured weights or standard defaults.
 *
 * Version: baseline-2.0
 */
@Injectable()
export class BaselineRanker implements RankingProvider {
  private static readonly VERSION = 'baseline-2.0';

  constructor(@Optional() private readonly deterministicScorer?: DeterministicScorerService) {}

  async rank(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): Promise<RankingResult> {
    const scorer = this.deterministicScorer ?? new DeterministicScorerService();
    const detResult = scorer.evaluate(job, preferences, candidateContext);
    return {
      score: detResult.finalScore,
      verdict: resolveRankingVerdict(detResult.finalScore),
      explanation: detResult.explanation,
      matchedSkills: detResult.matchedSkills,
      missingSkills: detResult.missingSkills,
      breakdown: detResult.breakdown,
      feasibility: candidateContext?.feasibility ?? null,
      reportData: null,
      rankingVersion: BaselineRanker.VERSION,
    };
  }
}
