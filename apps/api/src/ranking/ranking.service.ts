import { Injectable, Logger } from '@nestjs/common';
import {
  CandidateRankingContext,
  RankingProvider,
  RankingResult,
} from './contracts/ranking-provider';
import { NormalizedJob } from '../common/types';
import { StoredPreferences } from '../preferences/preferences.repository';
import { RankingValidationError } from '../common/errors';

@Injectable()
export class RankingService {
  private readonly logger = new Logger(RankingService.name);

  constructor(private readonly rankingProvider: RankingProvider) {}

  async rankJob(
    job: NormalizedJob,
    preferences: StoredPreferences,
    candidateContext?: CandidateRankingContext,
  ): Promise<RankingResult> {
    const result = await this.rankingProvider.rank(job, preferences, candidateContext);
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
