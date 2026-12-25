import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Logger,
  Optional,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireStrictJwt } from '../auth/decorators/auth.decorators';
import { JobRepository } from './jobs.repository';
import { RankingService } from '../ranking/ranking.service';
import { PreferencesRepository } from '../preferences/preferences.repository';
import { PrismaService } from '../storage/prisma.service';
import { ExtensionIngestDto, ExtensionIngestSchema } from './dto/extension-ingest.dto';
import {
  GenerateTailoredDocumentDto,
  GenerateTailoredDocumentSchema,
  JobTranslationResponseDto,
  TailoredCoverLetterResponseDto,
  TailoredPitchResponseDto,
  TailoredResumeResponseDto,
  TranslateJobDto,
  TranslateJobSchema,
} from './dto/job-application.dto';
import { parseBoundedIntParam } from '../common/validation/query-params.util';
import {
  extractSalaryFromText,
  inferSeniority,
  inferWorkMode,
  stripHtml,
} from '../common/text-utils';
import { ExtensionIngestResponse, JobReportData, NormalizedJob } from '@runglane/shared-types';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';
import { CandidateRankingContext, RankingResult } from '../ranking/contracts/ranking-provider';
import { LlmHarness } from '../ranking/harness/llm-harness.interface';
import { RankingQueue } from '../ranking/queue/ranking-queue.interface';
import { LlmQuotaExceededError } from '../ranking/harness/llm-quota-exceeded.error';
import { ByokKeyInvalidException, ByokKeyRequiredException } from '../common/errors';
import { AppConfig } from '../config/configuration';
import { BypassResponseEnvelope } from '../common/decorators/response.decorator';
import { JobTranslationService } from './job-translation.service';
import { JobTailoringService } from './job-tailoring.service';
import { resolveTranslatedDescription } from '../ranking/ranking-cache.util';
import { EmbeddingService } from '../embeddings/embedding.service';
import { HybridSearchRepository } from '../embeddings/hybrid-search.repository';
import { buildSafePdfFilename, JobPdfExportService } from './job-pdf-export.service';
import {
  buildDeduplicationKey,
  normalizeJobUrl,
  normalizeCompany,
  normalizeTitle,
} from './job-deduplication';

@ApiTags('Jobs')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('jobs')
export class JobsController {
  private readonly logger = new Logger(JobsController.name);
  private readonly inFlightRankings = new Map<string, Promise<RankingResult | null>>();

  constructor(
    private readonly jobRepository: JobRepository,
    private readonly rankingService: RankingService,
    private readonly preferencesRepository: PreferencesRepository,
    private readonly prisma: PrismaService,
    private readonly llmHarness: LlmHarness,
    @Optional() private readonly rankingQueue?: RankingQueue,
    @Optional() private readonly configService?: ConfigService<AppConfig, true>,
    @Optional() private readonly translationService?: JobTranslationService,
    @Optional() private readonly tailoringService?: JobTailoringService,
    @Optional() private readonly pdfExportService?: JobPdfExportService,
    @Optional() private readonly embeddingService?: EmbeddingService,
    @Optional() private readonly hybridSearch?: HybridSearchRepository,
  ) {}

  private getTranslationService(): JobTranslationService {
    return (
      this.translationService ??
      new JobTranslationService(this.prisma, this.llmHarness, this.configService)
    );
  }

  private getTailoringService(): JobTailoringService {
    return (
      this.tailoringService ??
      new JobTailoringService(this.prisma, this.llmHarness, this.configService)
    );
  }

  private getPdfExportService(): JobPdfExportService {
    return this.pdfExportService ?? new JobPdfExportService();
  }

  private parseReportData(raw?: string | null): JobReportData | null {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as JobReportData;
    } catch {
      return null;
    }
  }

  @Get('lookup')
  @ApiOperation({
    summary: 'Check if a job has already been ingested/ranked by the authenticated user',
    description:
      'Performs deterministic lookup using platform ID, clean URL, or company/title metadata.',
  })
  @ApiQuery({ name: 'url', required: false, type: String })
  @ApiQuery({ name: 'sourceJobId', required: false, type: String })
  @ApiQuery({ name: 'company', required: false, type: String })
  @ApiQuery({ name: 'title', required: false, type: String })
  async lookupJob(
    @CurrentUser('id') userId: string,
    @Query('url') url?: string,
    @Query('sourceJobId') sourceJobId?: string,
    @Query('company') company?: string,
    @Query('title') title?: string,
  ) {
    let jobRecord: any = null;

    // 1. Try deduplicationKey if sourceJobId or url is present
    if (sourceJobId || url) {
      const tempJob: NormalizedJob = {
        sourceId: 'extension',
        sourceJobId: sourceJobId ?? null,
        ownerUserId: userId,
        canonicalUrl: url ?? '',
        company: company ?? '',
        title: title ?? '',
        applyUrl: null,
        rawSalary: null,
        description: null,
        location: null,
        workMode: null,
        employmentType: null,
        seniority: null,
        postedAt: null,
      };
      const deduplicationKey = buildDeduplicationKey(tempJob);
      jobRecord = await this.prisma.job.findFirst({
        where: { deduplicationKey, ownerUserId: userId },
        include: {
          scores: {
            where: {
              userId,
              NOT: [
                { rankingVersion: { contains: 'fallback' } },
                { explanation: { startsWith: '[Fallback:' } },
              ],
            },
            orderBy: { scoredAt: 'desc' },
            take: 1,
          },
        },
      });
    }

    // 2. If not found, try exact normalized canonicalUrl match (and bounded prefix candidates verified after normalization)
    if (!jobRecord && url) {
      const cleanUrl = normalizeJobUrl(url);
      const exactUrls = Array.from(new Set([cleanUrl, url]));
      const scoreInclude = {
        scores: {
          where: {
            userId,
            NOT: [
              { rankingVersion: { contains: 'fallback' } },
              { explanation: { startsWith: '[Fallback:' } },
            ],
          },
          orderBy: { scoredAt: 'desc' as const },
          take: 1,
        },
      };

      jobRecord = await this.prisma.job.findFirst({
        where: {
          ownerUserId: userId,
          canonicalUrl: { in: exactUrls },
        },
        include: scoreInclude,
      });

      if (!jobRecord && typeof this.prisma.job.findMany === 'function') {
        const candidates = await this.prisma.job.findMany({
          where: {
            ownerUserId: userId,
            canonicalUrl: { startsWith: cleanUrl },
          },
          take: 20,
          include: scoreInclude,
        });
        jobRecord =
          candidates.find((candidate) => normalizeJobUrl(candidate.canonicalUrl) === cleanUrl) ??
          null;
      }
    }

    // 3. Fallback: match by company and title
    if (!jobRecord && company && title) {
      const normCompany = normalizeCompany(company);
      const normTitle = normalizeTitle(title);
      const userJobs = await this.prisma.job.findMany({
        where: { ownerUserId: userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          scores: {
            where: {
              userId,
              NOT: [
                { rankingVersion: { contains: 'fallback' } },
                { explanation: { startsWith: '[Fallback:' } },
              ],
            },
            orderBy: { scoredAt: 'desc' },
            take: 1,
          },
        },
      });

      jobRecord = userJobs.find(
        (j) => normalizeCompany(j.company) === normCompany && normalizeTitle(j.title) === normTitle,
      );
    }

    if (!jobRecord) {
      return {
        exists: false,
        job: null,
        latestScore: null,
        ...(this.rankingQueue?.isPaused()
          ? { rankingPausedUntil: this.rankingQueue.getPausedUntil()?.toISOString() ?? null }
          : {}),
      };
    }

    const latest = jobRecord.scores?.[0];
    return {
      exists: true,
      job: {
        id: jobRecord.id,
        title: jobRecord.title,
        company: jobRecord.company,
        canonicalUrl: jobRecord.canonicalUrl,
        applyUrl: jobRecord.applyUrl,
        ownerUserId: jobRecord.ownerUserId,
      },
      latestScore: latest
        ? {
            score: latest.score,
            verdict: latest.verdict ?? null,
            explanation: latest.explanation,
            matchedSkills: JSON.parse(latest.matchedSkills || '[]'),
            missingSkills: JSON.parse(latest.missingSkills || '[]'),
            reportData: this.parseReportData(latest.reportData),
            rankingVersion: latest.rankingVersion,
            scoredAt: latest.scoredAt,
          }
        : null,
      ...(this.rankingQueue?.isPaused()
        ? { rankingPausedUntil: this.rankingQueue.getPausedUntil()?.toISOString() ?? null }
        : {}),
    };
  }

  @Post('user-ingest')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ingest and rank a job posting from the browser extension',
    description:
      'Saves a job posting isolated strictly to the authenticated user and immediately computes an AI match score against their profile.',
  })
  @ApiBody({ type: ExtensionIngestDto })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Job successfully ingested and scored for the candidate',
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on input payload',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async ingestUserJob(
    @CurrentUser('id') userId: string,
    @Body() body: ExtensionIngestDto,
  ): Promise<ExtensionIngestResponse> {
    const validated = ExtensionIngestSchema.parse(body);

    const cleanDescription = validated.description ? stripHtml(validated.description) : null;
    const resolvedCompany = validated.company.trim();
    const resolvedTitle = validated.title.trim();
    const resolvedLocation = validated.location?.trim() ?? null;

    const parsedPostedAt = validated.postedAt ? new Date(validated.postedAt) : new Date();
    const normalizedJob: NormalizedJob = {
      sourceId: 'extension',
      sourceJobId: validated.sourceJobId ?? null,
      ownerUserId: userId,
      canonicalUrl: validated.canonicalUrl,
      applyUrl: validated.applyUrl ?? null,
      rawSalary: validated.rawSalary?.trim() || extractSalaryFromText(cleanDescription) || null,
      company: resolvedCompany,
      title: resolvedTitle,
      description: cleanDescription,
      location: resolvedLocation,
      workMode:
        validated.workMode ??
        inferWorkMode(resolvedLocation, resolvedTitle, undefined, cleanDescription),
      employmentType: validated.employmentType ?? null,
      seniority: validated.seniority ?? inferSeniority(resolvedTitle, cleanDescription),
      postedAt: Number.isNaN(parsedPostedAt.getTime()) ? new Date() : parsedPostedAt,
    };

    // 1. Upsert job into database with ownerUserId scoping
    const { record, isNew } = await this.jobRepository.upsertJob(normalizedJob);

    // 2. Check if an existing score already exists for this job & user (excluding invalid fallback scores)
    if (!validated.forceRerank) {
      const existingScore = await this.prisma.jobScore.findFirst({
        where: {
          jobId: record.id,
          userId,
          NOT: [
            { rankingVersion: { contains: 'fallback' } },
            { explanation: { startsWith: '[Fallback:' } },
          ],
        },
        orderBy: { scoredAt: 'desc' },
      });

      if (existingScore) {
        return {
          success: true,
          job: {
            id: record.id,
            title: record.title,
            company: record.company,
            canonicalUrl: record.canonicalUrl,
            applyUrl: record.applyUrl,
            ownerUserId: userId,
            isNew: false,
          },
          ranking: {
            score: existingScore.score,
            verdict: existingScore.verdict ?? null,
            explanation: existingScore.explanation,
            matchedSkills: JSON.parse(existingScore.matchedSkills || '[]'),
            missingSkills: JSON.parse(existingScore.missingSkills || '[]'),
            reportData: this.parseReportData(existingScore.reportData),
            rankingVersion: existingScore.rankingVersion,
          },
          rankingError: null,
          message: 'Job retrieved from database (already ranked)',
        };
      }
    }

    // Proactively clean up any stale fallback dummy scores for this job
    if (typeof this.prisma.jobScore?.deleteMany === 'function') {
      await this.prisma.jobScore
        .deleteMany({
          where: {
            jobId: record.id,
            userId,
            OR: [
              { rankingVersion: { contains: 'fallback' } },
              { explanation: { startsWith: '[Fallback:' } },
            ],
          },
        })
        .catch(() => undefined);
    }

    // 3. Load preferences for this user
    let prefs = this.preferencesRepository.findOrCreateForUser
      ? await this.preferencesRepository.findOrCreateForUser(userId)
      : await this.preferencesRepository.findOrCreateDefault();

    if (!prefs) {
      prefs = await this.preferencesRepository.findOrCreateDefault();
    }

    // 4. Load candidate profile context (headline, bio, primary CV text)
    let candidateContext: CandidateRankingContext | undefined;
    const profile = await this.prisma.userProfile.findUnique({
      where: { id: userId },
      include: {
        user: {
          select: {
            documents: { where: { type: 'cv', isPrimary: true }, take: 1 },
            experiences: { take: 5, orderBy: { displayOrder: 'asc' } },
          },
        },
      },
    });

    if (profile) {
      candidateContext = {
        userId: profile.id,
        name: profile.name,
        headline: profile.headline,
        bio: profile.bio,
        currentCompensation: profile.currentCompensation,
        targetCompensation: profile.targetCompensation,
        openToRelocation: profile.openToRelocation,
        relocationLocations: JSON.parse(profile.relocationLocations || '[]'),
        needsVisaSponsorship: profile.needsVisaSponsorship,
        authorizedCountries: JSON.parse(profile.authorizedCountries || '[]'),
        preferredLocations: JSON.parse(profile.preferredLocationsJson || '[]'),
        targetLocations: JSON.parse(profile.targetLocations || '[]'),
        targetWorkModes: JSON.parse(profile.targetWorkModes || '[]'),
        targetSeniority: JSON.parse(profile.targetSeniority || '[]'),
        targetTitles: JSON.parse(profile.targetTitles || '[]'),
        cvText: profile.user?.documents[0]?.extractedText,
        experienceNotes: (profile.user?.experiences ?? [])
          .map((e) => e.notes)
          .filter((n): n is string => Boolean(n)),
      };
    }

    // 5. Compute real-time AI match score with concurrency mutex
    const lockKey = `${userId}:${record.id}`;
    let rankingResult: RankingResult | null = null;
    let rankingError: string | null = null;
    let quotaExceeded = false;
    let quotaResetAt: string | null = null;

    if (this.inFlightRankings.has(lockKey)) {
      try {
        rankingResult = await this.inFlightRankings.get(lockKey)!;
      } catch (err: unknown) {
        if (err instanceof ByokKeyRequiredException || err instanceof ByokKeyInvalidException) {
          throw err;
        }
        if (err instanceof LlmQuotaExceededError) {
          quotaExceeded = true;
          quotaResetAt = err.resetAt.toISOString();
          if (this.rankingQueue) {
            this.rankingQueue.pauseUntil(
              err.resetAt,
              `User ingest quota exceeded for ${err.provider}/${err.model}`,
            );
          }
        }
        rankingError = err instanceof Error ? err.message : String(err);
      }
    } else {
      const rankingPromise = (async () => {
        const effectiveDescription = await resolveTranslatedDescription(
          this.prisma,
          record.id,
          normalizedJob.description,
        );
        const jobForRanking: NormalizedJob =
          effectiveDescription !== normalizedJob.description
            ? { ...normalizedJob, description: effectiveDescription }
            : normalizedJob;
        const result = await this.rankingService.rankJob(jobForRanking, prefs, candidateContext);
        await this.jobRepository.saveScore(record.id, result, userId);
        if (this.embeddingService && this.hybridSearch) {
          const text =
            `${jobForRanking.title}\n${jobForRanking.company}\n${jobForRanking.description ?? ''}`.trim();
          const hash = EmbeddingService.hashText(text);
          const embedded = await this.embeddingService.embedText(text);
          if (embedded) {
            await this.hybridSearch
              .storeJobEmbedding(record.id, embedded.values, embedded.model, hash)
              .catch(() => undefined);
          }
        }
        return result;
      })();

      this.inFlightRankings.set(lockKey, rankingPromise);
      try {
        rankingResult = await rankingPromise;
      } catch (err: unknown) {
        if (err instanceof ByokKeyRequiredException || err instanceof ByokKeyInvalidException) {
          throw err;
        }
        if (err instanceof LlmQuotaExceededError) {
          quotaExceeded = true;
          quotaResetAt = err.resetAt.toISOString();
          if (this.rankingQueue) {
            this.rankingQueue.pauseUntil(
              err.resetAt,
              `User ingest quota exceeded for ${err.provider}/${err.model}`,
            );
          }
        }
        rankingError = err instanceof Error ? err.message : String(err);
        this.logger.warn(`Could not compute ranking for user job ${record.id}: ${rankingError}`);
      } finally {
        this.inFlightRankings.delete(lockKey);
      }
    }

    return {
      success: !rankingError,
      job: {
        id: record.id,
        title: record.title,
        company: record.company,
        canonicalUrl: record.canonicalUrl,
        applyUrl: record.applyUrl,
        ownerUserId: userId,
        isNew,
      },
      ranking: rankingResult
        ? {
            score: rankingResult.score,
            verdict: rankingResult.verdict ?? null,
            explanation: rankingResult.explanation,
            matchedSkills: rankingResult.matchedSkills,
            missingSkills: rankingResult.missingSkills,
            reportData: rankingResult.reportData ?? null,
            ...(rankingResult.feasibility ? { feasibility: rankingResult.feasibility } : {}),
            rankingVersion: rankingResult.rankingVersion,
          }
        : null,
      rankingError: rankingError ?? null,
      ...(quotaExceeded ? { quotaExceeded: true, quotaResetAt } : {}),
      message: rankingError
        ? quotaExceeded
          ? 'Daily AI ranking quota reached. Evaluations will resume tomorrow.'
          : `Job saved, but AI ranking failed: ${rankingError}`
        : isNew
          ? 'Job saved and ranked successfully'
          : 'Job updated and re-ranked successfully',
    };
  }

  @Get('user-saved')
  @ApiOperation({
    summary: 'List jobs saved by the authenticated user',
    description: 'Retrieves all extension-saved jobs belonging to the current user.',
  })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiQuery({ name: 'offset', required: false, type: Number, example: 0 })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'List of saved jobs for user',
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getUserSavedJobs(
    @CurrentUser('id') userId: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const parsedLimit = parseBoundedIntParam(limit, {
      name: 'limit',
      defaultValue: 20,
      min: 1,
      max: 100,
    });
    const parsedOffset = parseBoundedIntParam(offset, {
      name: 'offset',
      defaultValue: 0,
      min: 0,
      max: 100_000,
    });

    const jobs = await this.prisma.job.findMany({
      where: { ownerUserId: userId },
      take: parsedLimit,
      skip: parsedOffset,
      orderBy: { createdAt: 'desc' },
      include: {
        scores: {
          where: { userId },
          orderBy: { scoredAt: 'desc' },
          take: 1,
        },
      },
    });

    return jobs.map((j) => ({
      ...j,
      latestScore: j.scores[0]
        ? {
            score: j.scores[0].score,
            verdict: j.scores[0].verdict ?? null,
            explanation: j.scores[0].explanation,
            matchedSkills: JSON.parse(j.scores[0].matchedSkills || '[]'),
            missingSkills: JSON.parse(j.scores[0].missingSkills || '[]'),
            reportData: this.parseReportData(j.scores[0].reportData),
            rankingVersion: j.scores[0].rankingVersion,
            scoredAt: j.scores[0].scoredAt,
          }
        : null,
    }));
  }

  // ---------------------------------------------------------------------------
  // On-Demand Role Description Translation, 1-Paragraph Pitch, Cover Letter & Tailored Resume
  // ---------------------------------------------------------------------------

  @Post(':id/translate')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Translate role description to English',
    description:
      'Translates a non-English role description into English using the configured AI provider (Gemini or Ollama) with database caching.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  @ApiBody({ type: TranslateJobDto, required: false })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Translated role description',
    type: JobTranslationResponseDto,
  })
  async translateJob(
    @CurrentUser('id') userId: string,
    @Param('id') jobId: string,
    @Body() body: TranslateJobDto = {},
  ): Promise<JobTranslationResponseDto> {
    const validated = TranslateJobSchema.parse(body ?? {});
    return this.getTranslationService().translateDescription(jobId, userId, validated.targetLang);
  }

  @Post(':id/tailor-pitch')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({
    summary: 'Generate genuine AI tailored application pitch',
    description:
      'Synthesizes a 1-paragraph (max 600 chars) bespoke application pitch grounded in candidate verified CV and experience notes using LlmHarness.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  async tailorPitch(
    @CurrentUser('id') userId: string,
    @Param('id') jobId: string,
  ): Promise<TailoredPitchResponseDto> {
    return this.getTailoringService().generatePitch(jobId, userId);
  }

  @Post(':id/cover-letter')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({
    summary: 'Generate a tailored English cover letter for this role',
    description:
      'Generates and caches an English cover letter strictly grounded in the candidate CV, profile, and experience.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  @ApiBody({ type: GenerateTailoredDocumentDto, required: false })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Generated or cached cover letter',
    type: TailoredCoverLetterResponseDto,
  })
  async generateCoverLetter(
    @CurrentUser('id') userId: string,
    @Param('id') jobId: string,
    @Body() body: GenerateTailoredDocumentDto = {},
  ): Promise<TailoredCoverLetterResponseDto> {
    const validated = GenerateTailoredDocumentSchema.parse(body ?? {});
    return this.getTailoringService().generateCoverLetter(jobId, userId, validated);
  }

  @Get(':id/cover-letter/pdf')
  @BypassResponseEnvelope()
  @Header('Content-Type', 'application/pdf')
  @ApiOperation({
    summary: 'Download generated cover letter as PDF',
    description: 'Streams the cached role-specific cover letter rendered as an ATS-friendly PDF.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  async downloadCoverLetterPdf(
    @CurrentUser('id') userId: string,
    @Param('id') jobId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const payload = await this.getTailoringService().getExportPayload(
      jobId,
      userId,
      'cover_letter',
    );
    const buffer = await this.getPdfExportService().renderCoverLetterPdf(
      payload.coverLetter!,
      payload.candidateHeader,
      payload.job,
    );
    const fileName = buildSafePdfFilename('cover-letter', payload.job.company, payload.job.title);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return new StreamableFile(buffer);
  }

  @Post(':id/tailored-resume')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({
    summary: 'Generate a role-specific tailored English resume',
    description:
      'Reorganizes and tailors verified candidate CV, experience, skills, and education for the target role without inventing facts.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  @ApiBody({ type: GenerateTailoredDocumentDto, required: false })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Generated or cached role-specific resume',
    type: TailoredResumeResponseDto,
  })
  async generateTailoredResume(
    @CurrentUser('id') userId: string,
    @Param('id') jobId: string,
    @Body() body: GenerateTailoredDocumentDto = {},
  ): Promise<TailoredResumeResponseDto> {
    const validated = GenerateTailoredDocumentSchema.parse(body ?? {});
    return this.getTailoringService().generateTailoredResume(jobId, userId, validated);
  }

  @Get(':id/tailored-resume/pdf')
  @BypassResponseEnvelope()
  @Header('Content-Type', 'application/pdf')
  @ApiOperation({
    summary: 'Download generated role-specific resume as PDF',
    description: 'Streams the cached role-specific resume rendered as an ATS-friendly PDF.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  async downloadTailoredResumePdf(
    @CurrentUser('id') userId: string,
    @Param('id') jobId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const payload = await this.getTailoringService().getExportPayload(
      jobId,
      userId,
      'tailored_resume',
    );
    const buffer = await this.getPdfExportService().renderTailoredResumePdf(
      payload.tailoredResume!,
    );
    const fileName = buildSafePdfFilename('resume', payload.job.company, payload.job.title);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return new StreamableFile(buffer);
  }
}
