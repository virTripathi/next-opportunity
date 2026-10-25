import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { NormalizedJob, SearchPreferences } from '@next-opportunity/shared-types';
import {
  CandidateRankingContext,
  RankingProvider,
  RankingResult,
} from './contracts/ranking-provider';
import { ModelRankingPayloadSchema } from './contracts/ranking-result.schema';
import { LlmHarness } from './harness/llm-harness.interface';
import { BaselineRanker } from './baseline.ranker';
import { buildRankingSystemPrompt, buildRankingUserPrompt } from './prompts/ranking-prompt';

/**
 * ModelRanker — ranks job opportunities using an LLM (Gemini or Ollama) via an injected LlmHarness.
 *
 * Guarantees:
 * - Deterministic schema enforcement via ModelRankingPayloadSchema
 * - Graceful fallback to BaselineRanker when configured (default: true)
 * - Clear lineage tracking in rankingVersion
 */
@Injectable()
export class ModelRanker implements RankingProvider {
  private readonly logger = new Logger(ModelRanker.name);

  constructor(
    private readonly harness: LlmHarness,
    private readonly baselineRanker: BaselineRanker,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  async rank(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): Promise<RankingResult> {
    const fallbackEnabled = this.configService.get('RANKING_FALLBACK_TO_BASELINE', {
      infer: true,
    });

    const systemPrompt = buildRankingSystemPrompt();
    const userPrompt = buildRankingUserPrompt(job, preferences, candidateContext);

    try {
      const payload = await this.harness.generateStructured({
        systemPrompt,
        userPrompt,
        schema: ModelRankingPayloadSchema,
        temperature: 0.2,
      });

      // Ensure score is clamped strictly to [0.0, 1.0]
      const clampedScore = Math.min(1.0, Math.max(0.0, payload.score));

      return {
        score: clampedScore,
        verdict: payload.verdict,
        explanation: payload.explanation,
        matchedSkills: payload.matchedSkills ?? [],
        missingSkills: payload.missingSkills ?? [],
        suggestedFilename: payload.suggestedFilename ?? null,
        reportMarkdown: payload.reportMarkdown ?? null,
        rankingVersion: `${this.harness.providerName}-${this.harness.modelName}`,
      };
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);

      if (fallbackEnabled) {
        this.logger.warn(
          `Model ranking failed for job "${job.title}" (${errorMsg}). Falling back to BaselineRanker.`,
        );

        const baselineResult = await this.baselineRanker.rank(job, preferences, candidateContext);
        return {
          ...baselineResult,
          explanation: `[Fallback: ${errorMsg}] ${baselineResult.explanation}`,
          rankingVersion: `${baselineResult.rankingVersion}-fallback`,
        };
      }

      throw err;
    }
  }
}
