import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  JobReportData,
  NormalizedJob,
  SCORE_APPLY_THRESHOLD,
  SCORE_REPORT_MIN_THRESHOLD,
  SearchPreferences,
} from '@runglane/shared-types';
import { AppConfig } from '../config/configuration';
import { RequestContext } from '../common/context/request-context';
import {
  CandidateRankingContext,
  RankingProvider,
  RankingResult,
} from './contracts/ranking-provider';
import { JobReportDataSchema, ModelRankingPayloadSchema } from './contracts/ranking-result.schema';
import { LlmHarness } from './harness/llm-harness.interface';
import { BaselineRanker } from './baseline.ranker';
import {
  buildRankingCandidateCacheBlock,
  buildRankingSystemPrompt,
  buildRankingUserPrompt,
  buildReportSystemPrompt,
  buildReportUserPrompt,
  JOB_REPORT_RESPONSE_SCHEMA,
  RANKING_CORE_RESPONSE_SCHEMA,
  RANKING_FULL_RESPONSE_SCHEMA,
} from './prompts/ranking-prompt';
import { DeterministicScorerService } from './funnel/deterministic-scorer.service';
import { filterGroundedSkills } from './funnel/job-skill-extractor';
import { extractSalaryFromText, inferWorkMode, stripHtml } from '../common/text-utils';
import { LlmQuotaExceededError } from './harness/llm-quota-exceeded.error';
import { resolveRankingVerdict } from './verdict.util';
import { computeRankingInputHash, extractCachedCvSkills } from './ranking-cache.util';

const INLINE_REPORT_MIN_SCORE = 0.7;

/**
 * ModelRanker — ranks job opportunities combining deterministic weight-based scoring
 * with LLM qualitative synthesis, prefix caching, and lazy fit-report generation.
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
    const isBackgroundWorker = RequestContext.getSource() === 'worker';
    const includeReportData =
      !isBackgroundWorker && detResult.finalScore >= INLINE_REPORT_MIN_SCORE;

    const systemPrompt = buildRankingSystemPrompt({ includeReportData });
    const cacheableContext = buildRankingCandidateCacheBlock(preferences, candidateContext);
    const userPrompt = buildRankingUserPrompt(cleanJob, preferences, candidateContext, detResult, {
      includeCandidateContext: false,
    });
    const inputHash = computeRankingInputHash(cleanJob, preferences, candidateContext);

    try {
      let rankingVersion = this.harness.providerName + '-' + this.harness.modelName;
      const payload = await this.harness.generateStructured({
        purpose: 'ranking',
        schemaName: includeReportData ? 'job_ranking_full' : 'job_ranking_core',
        onProvider: (provider, model) => {
          rankingVersion = provider + '-' + model;
        },
        systemPrompt,
        cacheableContext,
        userPrompt,
        schema: ModelRankingPayloadSchema,
        responseSchema: includeReportData
          ? RANKING_FULL_RESPONSE_SCHEMA
          : RANKING_CORE_RESPONSE_SCHEMA,
        temperature: 0.2,
        thinkingLevel: includeReportData ? 'low' : 'minimal',
      });

      const llmScore = Math.min(1.0, Math.max(0.0, payload.score));
      const feasibilityPenalty =
        (candidateContext?.feasibility?.locationPenalty ?? 0) +
        (candidateContext?.feasibility?.sponsorshipPenalty ?? 0);
      // Avoid a one-way Math.min ceiling that silences genuine semantic matches while preserving SKIP/feasibility vetoes.
      const blendedRaw =
        payload.verdict === 'SKIP' && llmScore < SCORE_APPLY_THRESHOLD
          ? Math.min(detResult.finalScore, llmScore)
          : feasibilityPenalty >= 0.12
            ? Math.min(detResult.finalScore, llmScore)
            : 0.35 * detResult.finalScore + 0.65 * llmScore;
      const finalScore = Math.min(1.0, Math.max(0.0, Number(blendedRaw.toFixed(4))));

      const candidateSkills = [
        ...(preferences.skills ?? []),
        ...(candidateContext?.skillsWithYears?.map((s) => s.name) ?? []),
        ...extractCachedCvSkills(candidateContext?.cvText),
      ];

      const grounded = filterGroundedSkills({
        jobText: `${cleanJob.title}\n${cleanJob.description ?? ''}`,
        candidateSkills,
        llmMatched: payload.matchedSkills ?? [],
        llmMissing: payload.missingSkills ?? [],
        deterministicMatched: detResult.matchedSkills,
        deterministicMissing: detResult.missingSkills,
      });

      const resolvedVerdict = resolveRankingVerdict(finalScore);

      return {
        score: finalScore,
        verdict: resolvedVerdict,
        explanation: payload.explanation || detResult.explanation,
        matchedSkills: grounded.matchedSkills,
        missingSkills: grounded.missingSkills,
        breakdown: detResult.breakdown,
        feasibility: candidateContext?.feasibility ?? null,
        reportData: finalScore >= SCORE_REPORT_MIN_THRESHOLD ? (payload.reportData ?? null) : null,
        inputHash,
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

  /**
   * Lazy on-demand generation of structured Fit & Strategy reportData for an
   * already-ranked job (avoids generating reports for skipped/unopened roles).
   */
  async generateReport(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    existingScore: {
      score: number;
      verdict?: string | null;
      explanation: string;
      matchedSkills: string[];
      missingSkills: string[];
    },
    candidateContext?: CandidateRankingContext,
  ): Promise<JobReportData> {
    const cleanJob: NormalizedJob = {
      ...job,
      description: stripHtml(job.description),
    };
    return this.harness.generateStructured({
      purpose: 'report',
      schemaName: 'job_fit_report',
      systemPrompt: buildReportSystemPrompt(),
      cacheableContext: buildRankingCandidateCacheBlock(preferences, candidateContext),
      userPrompt: buildReportUserPrompt(cleanJob, existingScore, candidateContext?.feasibility),
      schema: JobReportDataSchema,
      responseSchema: JOB_REPORT_RESPONSE_SCHEMA,
      temperature: 0.2,
      thinkingLevel: 'low',
    });
  }
}
