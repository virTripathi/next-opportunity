import { isBoardSource } from '../job-sources/boards/providers';
import { BaselineRanker } from './baseline.ranker';
import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  CandidateRankingContext,
  RankingProvider,
  RankingResult,
} from './contracts/ranking-provider';
import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import { RankingValidationError } from '../common/errors';
import { RequestContext } from '../common/context/request-context';
import { FeasibilityScorerService } from './funnel/feasibility-scorer.service';
import { ModelRanker } from './model.ranker';

@Injectable()
export class RankingService {
  private readonly logger = new Logger(RankingService.name);

  constructor(
    private readonly rankingProvider: RankingProvider,
    @Optional() private readonly feasibilityScorer?: FeasibilityScorerService,
    @Optional() private readonly modelRanker?: ModelRanker,
    private readonly baseline: BaselineRanker = new BaselineRanker(),
  ) {}

  async rankJob(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
    options?: { allowBoardAi?: boolean },
  ): Promise<RankingResult> {
    let enrichedContext = candidateContext;
    if (this.feasibilityScorer && !candidateContext?.feasibility) {
      const feasibility = await this.feasibilityScorer.evaluate(job, preferences, candidateContext);
      enrichedContext = { ...candidateContext, feasibility };
    }

    const isHttpInteractive = RequestContext.getSource() === 'http';
    const allowBoardAi = Boolean(options?.allowBoardAi && isHttpInteractive);

    const activeProvider =
      isBoardSource(job.sourceId) && !allowBoardAi
        ? this.baseline
        : RequestContext.getByokCredentials() && this.modelRanker
          ? this.modelRanker
          : allowBoardAi && this.modelRanker
            ? this.modelRanker
            : this.rankingProvider;
    const result = await activeProvider.rank(job, preferences, enrichedContext);
    if (!result.feasibility && enrichedContext?.feasibility) {
      result.feasibility = enrichedContext.feasibility;
    }
    this.validateResult(result);
    return result;
  }

  private validateResult(result: RankingResult): void {
    if (typeof result.score !== 'number' || isNaN(result.score)) {
      throw new RankingValidationError('Ranking score must be a number');
    }
    if (result.score < 0 || result.score > 1) {
      throw new RankingValidationError(
        `Ranking score ${result.score} is out of valid range [0.0, 1.0]`,
      );
    }
    if (!result.explanation || result.explanation.trim().length === 0) {
      throw new RankingValidationError('Ranking explanation must not be empty');
    }
    if (!result.rankingVersion) {
      throw new RankingValidationError('Ranking version must be specified');
    }
    if (!Array.isArray(result.matchedSkills) || !Array.isArray(result.missingSkills)) {
      throw new RankingValidationError('matchedSkills and missingSkills must be arrays');
    }
  }
}
