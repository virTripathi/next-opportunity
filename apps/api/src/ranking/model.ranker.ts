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
import { DeterministicScorerService } from './funnel/deterministic-scorer.service';
import { LlmQuotaExceededError } from './harness/llm-quota-exceeded.error';

/**
 * ModelRanker — ranks job opportunities combining deterministic weight-based scoring
 * with LLM (Gemini or Ollama) qualitative synthesis and report generation.
 *
 * Guarantees:
 * - Deterministic score calibrated by user-configured weights
 * - Deep qualitative strategy report when score >= 0.60
 * - Graceful fallback to BaselineRanker when configured
 */
@Injectable()
export class ModelRanker implements RankingProvider {
  private readonly logger = new Logger(ModelRanker.name);

  constructor(
    private readonly harness: LlmHarness,
    private readonly baselineRanker: BaselineRanker,
    private readonly deterministicScorer: DeterministicScorerService,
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

    const detResult = this.deterministicScorer.evaluate(job, preferences, candidateContext);
    const systemPrompt = buildRankingSystemPrompt();
    const userPrompt = buildRankingUserPrompt(job, preferences, candidateContext, detResult);

    try {
      const payload = await this.harness.generateStructured({
        systemPrompt,
        userPrompt,
        schema: ModelRankingPayloadSchema,
        temperature: 0.2,
      });

      // Calibrate score with deterministic user weights while respecting semantic SKIP / low LLM rejections
      const llmScore = Math.min(1.0, Math.max(0.0, payload.score));
      const finalScore =
        payload.verdict === 'SKIP' || llmScore < 0.5
          ? Math.min(detResult.finalScore, llmScore, payload.verdict === 'SKIP' ? 0.35 : llmScore)
          : detResult.finalScore;

      return {
        score: finalScore,
        verdict:
          payload.verdict ??
          (finalScore >= 0.75 ? 'PRIORITIZE' : finalScore >= 0.5 ? 'APPLY' : 'SKIP'),
        explanation: payload.explanation || detResult.explanation,
        matchedSkills: this.deduplicateSkills([
          ...(payload.matchedSkills ?? []),
          ...detResult.matchedSkills,
        ]),
        missingSkills: this.deduplicateSkills([
          ...(payload.missingSkills ?? []),
          ...detResult.missingSkills,
        ]),
        breakdown: detResult.breakdown,
        suggestedFilename: payload.suggestedFilename ?? null,
        reportMarkdown: payload.reportMarkdown ?? null,
        rankingVersion: `${this.harness.providerName}-${this.harness.modelName}`,
      };
    } catch (err: unknown) {
      if (err instanceof LlmQuotaExceededError) {
        throw err;
      }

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

  private deduplicateSkills(skills: string[]): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const skill of skills) {
      const lower = skill.toLowerCase().trim();
      if (lower && !seen.has(lower)) {
        seen.add(lower);
        result.push(skill);
      }
    }
    return result;
  }
}
