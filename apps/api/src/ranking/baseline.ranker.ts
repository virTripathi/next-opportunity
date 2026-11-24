import { Injectable, Optional } from '@nestjs/common';
import { NormalizedJob, SearchPreferences } from '@next-opportunity/shared-types';
import {
  CandidateRankingContext,
  RankingProvider,
  RankingResult,
} from './contracts/ranking-provider';
import { DeterministicScorerService } from './funnel/deterministic-scorer.service';

/**
 * BaselineRanker — deterministic, no external calls, no API key required.
 * Evaluates candidate-job fit using user-configured weights or standard defaults.
 *
 * Version: baseline-2.0
 */
@Injectable()
export class BaselineRanker implements RankingProvider {
  private static readonly VERSION = 'baseline-2.0';

  constructor(
    @Optional() private readonly deterministicScorer?: DeterministicScorerService,
  ) {}

  async rank(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): Promise<RankingResult> {
    if (this.deterministicScorer) {
      const detResult = this.deterministicScorer.evaluate(job, preferences, candidateContext);
      return {
        score: detResult.finalScore,
        verdict:
          detResult.finalScore >= 0.75
            ? 'PRIORITIZE'
            : detResult.finalScore >= 0.5
              ? 'APPLY'
              : 'SKIP',
        explanation: detResult.explanation,
        matchedSkills: detResult.matchedSkills,
        missingSkills: detResult.missingSkills,
        breakdown: detResult.breakdown,
        suggestedFilename: null,
        reportMarkdown: null,
        rankingVersion: BaselineRanker.VERSION,
      };
    }

    // Fallback if service not injected (e.g. isolated legacy unit test)
    const scorer = new DeterministicScorerService();
    const detResult = scorer.evaluate(job, preferences, candidateContext);
    return {
      score: detResult.finalScore,
      verdict:
        detResult.finalScore >= 0.75
          ? 'PRIORITIZE'
          : detResult.finalScore >= 0.5
            ? 'APPLY'
            : 'SKIP',
      explanation: detResult.explanation,
      matchedSkills: detResult.matchedSkills,
      missingSkills: detResult.missingSkills,
      breakdown: detResult.breakdown,
      suggestedFilename: null,
      reportMarkdown: null,
      rankingVersion: BaselineRanker.VERSION,
    };
  }
}
