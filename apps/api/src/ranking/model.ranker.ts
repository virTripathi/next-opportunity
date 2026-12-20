import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { NormalizedJob, SearchPreferences } from '@nextop/shared-types';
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
import { extractJobSkills, filterGroundedSkills } from './funnel/job-skill-extractor';
import { extractSalaryFromText, inferWorkMode, stripHtml } from '../common/text-utils';
import { LlmQuotaExceededError } from './harness/llm-quota-exceeded.error';
import { resolveRankingVerdict } from './verdict.util';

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

    const cleanDescription = stripHtml(job.description);
    const cleanJob: NormalizedJob = {
      ...job,
      description: cleanDescription,
      workMode: job.workMode ?? inferWorkMode(job.title, job.location, undefined, cleanDescription),
      rawSalary: job.rawSalary ?? extractSalaryFromText(cleanDescription) ?? undefined,
    };

    const detResult = this.deterministicScorer.evaluate(cleanJob, preferences, candidateContext);
    const systemPrompt = buildRankingSystemPrompt();
    const userPrompt = buildRankingUserPrompt(cleanJob, preferences, candidateContext, detResult);

    try {
      let rankingVersion = this.harness.providerName + '-' + this.harness.modelName;
      const payload = await this.harness.generateStructured({
        purpose: 'ranking',
        onProvider: (provider, model) => {
          rankingVersion = provider + '-' + model;
        },
        systemPrompt,
        userPrompt,
        schema: ModelRankingPayloadSchema,
        temperature: 0.2,
      });

      // Calibrate score using the stricter of deterministic scoring and semantic LLM evaluation
      const llmScore = Math.min(1.0, Math.max(0.0, payload.score));
      const finalScore =
        payload.verdict === 'SKIP'
          ? Math.min(detResult.finalScore, llmScore, 0.35)
          : Math.min(detResult.finalScore, llmScore);

      const candidateSkills = [
        ...(preferences.skills ?? []),
        ...(candidateContext?.skillsWithYears?.map((s) => s.name) ?? []),
        ...extractJobSkills('', candidateContext?.cvText),
      ];

      const grounded = filterGroundedSkills({
        jobText: `${cleanJob.title}\n${cleanJob.description ?? ''}`,
        candidateSkills,
        llmMatched: payload.matchedSkills ?? [],
        llmMissing: payload.missingSkills ?? [],
        deterministicMatched: detResult.matchedSkills,
        deterministicMissing: detResult.missingSkills,
      });

      const resolvedVerdict =
        finalScore < 0.5 ? 'SKIP' : (payload.verdict ?? resolveRankingVerdict(finalScore));

      return {
        score: finalScore,
        verdict: resolvedVerdict,
        explanation: payload.explanation || detResult.explanation,
        matchedSkills: grounded.matchedSkills,
        missingSkills: grounded.missingSkills,
        breakdown: detResult.breakdown,
        feasibility: candidateContext?.feasibility ?? null,
        reportData: finalScore >= 0.6 ? (payload.reportData ?? null) : null,
        rankingVersion,
      };
    } catch (err: unknown) {
      if (err instanceof LlmQuotaExceededError || err instanceof HttpException) {
        throw err;
      }

      const errorMsg = err instanceof Error ? err.message : String(err);

      if (fallbackEnabled) {
        this.logger.warn(
          `Model ranking failed for job "${cleanJob.title}" (${errorMsg}). Falling back to BaselineRanker.`,
        );

        const baselineResult = await this.baselineRanker.rank(
          cleanJob,
          preferences,
          candidateContext,
        );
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
