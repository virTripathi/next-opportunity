import * as crypto from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/auth.decorators';
import { JobRepository } from './jobs.repository';
import { RankingService } from '../ranking/ranking.service';
import { PreferencesRepository } from '../preferences/preferences.repository';
import { PrismaService } from '../storage/prisma.service';
import { ExtensionIngestDto, ExtensionIngestSchema } from './dto/extension-ingest.dto';
import {
  MissedJobDto,
  MissedJobSchema,
  JobFeedbackDto,
  JobFeedbackSchema,
} from './dto/job-feedback.dto';
import {
  TrackApplicationDto,
  TrackApplicationSchema,
  UpdateApplicationDto,
  UpdateApplicationSchema,
  TailoredPitchResponseDto,
} from './dto/job-application.dto';
import { notifyMissedJob, notifyJobFeedback, isSlackConfigured } from './slack.util';
import {
  extractSalaryFromText,
  inferSeniority,
  inferWorkMode,
  stripHtml,
} from '../common/text-utils';
import { ExtensionIngestResponse, NormalizedJob } from '@next-opportunity/shared-types';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';
import { CandidateRankingContext, RankingResult } from '../ranking/contracts/ranking-provider';
import { DocumentsService } from '../documents/documents.service';
import { LlmHarness } from '../ranking/harness/llm-harness.interface';
import { RankingQueue } from '../ranking/queue/ranking-queue.interface';
import { LlmQuotaExceededError } from '../ranking/harness/llm-quota-exceeded.error';
import { AppConfig } from '../config/configuration';
import {
  buildTailoringSystemPrompt,
  buildTailoringUserPrompt,
  CandidateTailoringContext,
} from '../ranking/prompts/tailoring-prompt';
import { z } from 'zod';
import {
  buildDeduplicationKey,
  normalizeJobUrl,
  normalizeCompany,
  normalizeTitle,
} from './job-deduplication';

@ApiTags('Jobs')
@ApiBearerAuth('bearerAuth')
@Controller('jobs')
export class JobsController {
  private readonly logger = new Logger(JobsController.name);
  private readonly inFlightRankings = new Map<string, Promise<RankingResult | null>>();

  constructor(
    private readonly jobRepository: JobRepository,
    private readonly rankingService: RankingService,
    private readonly preferencesRepository: PreferencesRepository,
    private readonly prisma: PrismaService,
    private readonly documentsService: DocumentsService,
    private readonly llmHarness: LlmHarness,
    @Optional() private readonly rankingQueue?: RankingQueue,
    @Optional() private readonly configService?: ConfigService<AppConfig, true>,
  ) {}

  private assertJobAccessible(job: { ownerUserId?: string | null } | null, userId: string): void {
    if (job?.ownerUserId && job.ownerUserId !== userId) {
      throw new ForbiddenException('Access denied: job belongs to another user');
    }
  }

  private safeEqual(a: string, b: string): boolean {
    const hashA = crypto.createHash('sha256').update(a).digest();
    const hashB = crypto.createHash('sha256').update(b).digest();
    return crypto.timingSafeEqual(hashA, hashB);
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
            suggestedFilename: latest.suggestedFilename ?? null,
            reportMarkdown: latest.reportMarkdown ?? null,
            reportStorageKey: latest.reportStorageKey ?? null,
            reportStorageProvider: latest.reportStorageProvider ?? null,
            reportWebViewUrl: latest.reportWebViewUrl ?? null,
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
      postedAt: validated.postedAt ? new Date(validated.postedAt) : new Date(),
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
            suggestedFilename: existingScore.suggestedFilename ?? null,
            reportMarkdown: existingScore.reportMarkdown ?? null,
            reportStorageKey: existingScore.reportStorageKey ?? null,
            reportStorageProvider: existingScore.reportStorageProvider ?? null,
            reportWebViewUrl: existingScore.reportWebViewUrl ?? null,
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
            documents: { where: { isPrimary: true }, take: 1 },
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
        const result = await this.rankingService.rankJob(normalizedJob, prefs, candidateContext);

        // Save strategy report to user's connected storage (Google Drive or Local)
        if (result && result.reportMarkdown) {
          try {
            const filename =
              result.suggestedFilename ||
              `${record.company}_${record.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.md`;
            const storageRes = await this.documentsService.saveCareerStrategyReport(
              userId,
              { id: record.id, title: record.title, company: record.company },
              filename,
              result.reportMarkdown,
            );
            result.reportStorageProvider = storageRes.storageProvider;
            result.reportStorageKey = storageRes.storageKey;
            result.reportWebViewUrl = storageRes.webViewUrl;
          } catch (saveDocErr: any) {
            this.logger.warn(`Could not save report file to storage: ${saveDocErr.message}`);
          }
        }

        await this.jobRepository.saveScore(record.id, result, userId);
        return result;
      })();

      this.inFlightRankings.set(lockKey, rankingPromise);
      try {
        rankingResult = await rankingPromise;
      } catch (err: unknown) {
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
            suggestedFilename: rankingResult.suggestedFilename ?? null,
            reportMarkdown: rankingResult.reportMarkdown ?? null,
            reportStorageKey: rankingResult.reportStorageKey ?? null,
            reportStorageProvider: rankingResult.reportStorageProvider ?? null,
            reportWebViewUrl: rankingResult.reportWebViewUrl ?? null,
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
    const parsedLimit = Math.min(limit ? parseInt(limit, 10) : 20, 100);
    const parsedOffset = offset ? parseInt(offset, 10) : 0;

    const jobs = await this.prisma.job.findMany({
      where: { ownerUserId: userId },
      take: isNaN(parsedLimit) ? 20 : parsedLimit,
      skip: isNaN(parsedOffset) ? 0 : parsedOffset,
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
            suggestedFilename: j.scores[0].suggestedFilename ?? null,
            reportMarkdown: j.scores[0].reportMarkdown ?? null,
            reportStorageKey: j.scores[0].reportStorageKey ?? null,
            reportStorageProvider: j.scores[0].reportStorageProvider ?? null,
            reportWebViewUrl: j.scores[0].reportWebViewUrl ?? null,
            rankingVersion: j.scores[0].rankingVersion,
            scoredAt: j.scores[0].scoredAt,
          }
        : null,
    }));
  }

  @Get('feedback-config')
  @Public()
  @ApiOperation({
    summary: 'Check if feedback and missed job reporting features are enabled',
  })
  getFeedbackConfig(): { enabled: boolean } {
    return { enabled: isSlackConfigured() };
  }

  @Post('missed-job')
  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Report a page where a job was missed by extension detection',
  })
  @ApiBody({ type: MissedJobDto })
  async reportMissedJob(
    @Body() body: MissedJobDto,
    @CurrentUser('id') userId?: string,
    @CurrentUser('email') userEmail?: string,
  ): Promise<{ success: boolean; message: string; reportId: string }> {
    if (!isSlackConfigured()) {
      throw new BadRequestException(
        'Reporting missed jobs is disabled because Slack integration is not configured',
      );
    }

    const validated = MissedJobSchema.parse(body);
    this.logger.log(`Missed job reported: ${validated.url}`);

    let domain = 'unknown';
    try {
      domain = new URL(validated.url).hostname.replace(/^www\./, '');
    } catch {
      domain = validated.url;
    }

    const domSnapshotStr =
      typeof validated.domSnapshot === 'string'
        ? validated.domSnapshot
        : validated.domSnapshot
          ? JSON.stringify(validated.domSnapshot)
          : null;

    let title = validated.title;
    if (
      !title &&
      typeof validated.domSnapshot === 'object' &&
      validated.domSnapshot &&
      'pageTitle' in validated.domSnapshot
    ) {
      title = (validated.domSnapshot as any).pageTitle as string;
    }

    const report = await this.prisma.missedJobReport.create({
      data: {
        userId: userId ?? null,
        url: validated.url,
        domain,
        title: title ?? null,
        message: validated.message ?? null,
        domSnapshot: domSnapshotStr,
        metadata: validated.metadata ? JSON.stringify(validated.metadata) : null,
        status: 'REPORTED',
      },
    });

    await notifyMissedJob({
      reportId: report.id,
      url: validated.url,
      domain,
      title,
      message: validated.message,
      hasSnapshot: !!domSnapshotStr,
      metadata: validated.metadata,
      userEmail,
    });

    return {
      success: true,
      message: 'Missed job reported, persisted, and team notified',
      reportId: report.id,
    };
  }

  @Get('missed-job/:id')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Fetch missed job report details for Switch agent or admin',
    description:
      'Authorized via x-switch-key header matching SWITCH_API_KEY or an authenticated admin JWT.',
  })
  async getMissedJobReport(
    @Param('id') id: string,
    @Headers('x-switch-key') switchKey?: string,
    @CurrentUser() user?: { id: string; role?: string },
  ) {
    const configuredSwitchKey =
      this.configService?.get('SWITCH_API_KEY', { infer: true }) || process.env.SWITCH_API_KEY;

    if (typeof switchKey === 'string' && switchKey.length > 0) {
      if (!configuredSwitchKey || !this.safeEqual(switchKey, configuredSwitchKey)) {
        throw new ForbiddenException('Invalid Switch API key');
      }
    } else if (user) {
      if (user.role !== 'admin') {
        throw new ForbiddenException('Admin role or valid x-switch-key required');
      }
    } else {
      throw new UnauthorizedException('Authentication or x-switch-key required');
    }

    const report = await this.prisma.missedJobReport.findUnique({ where: { id } });
    if (!report) {
      throw new NotFoundException(`MissedJobReport with ID "${id}" not found`);
    }

    let domSnapshot: unknown = report.domSnapshot;
    if (typeof report.domSnapshot === 'string') {
      try {
        domSnapshot = JSON.parse(report.domSnapshot);
      } catch {
        domSnapshot = report.domSnapshot;
      }
    }

    let metadata: unknown = report.metadata;
    if (typeof report.metadata === 'string') {
      try {
        metadata = JSON.parse(report.metadata);
      } catch {
        metadata = report.metadata;
      }
    }

    return {
      id: report.id,
      url: report.url,
      domain: report.domain,
      title: report.title,
      message: report.message,
      domSnapshot,
      metadata,
      status: report.status,
      createdAt: report.createdAt,
    };
  }

  @Post('feedback')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Submit candidate feedback and page markdown for an evaluated job',
  })
  @ApiBody({ type: JobFeedbackDto })
  async submitJobFeedback(
    @CurrentUser('id') userId: string,
    @CurrentUser('email') userEmail: string,
    @Body() body: JobFeedbackDto,
  ): Promise<{ success: boolean; message: string }> {
    if (!isSlackConfigured()) {
      throw new BadRequestException(
        'Feedback is disabled because Slack integration is not configured',
      );
    }

    const validated = JobFeedbackSchema.parse(body);
    this.logger.log(`Job feedback submitted for job ${validated.jobId} by user ${userId}`);

    const job = await this.prisma.job.findUnique({
      where: { id: validated.jobId },
      select: { title: true, company: true, canonicalUrl: true, ownerUserId: true },
    });
    if (!job) {
      throw new NotFoundException(`Job with ID "${validated.jobId}" not found`);
    }
    this.assertJobAccessible(job, userId);

    const domSnapshotStr =
      typeof validated.domSnapshot === 'string'
        ? validated.domSnapshot
        : validated.domSnapshot
          ? JSON.stringify(validated.domSnapshot)
          : null;

    await this.prisma.jobFeedback.create({
      data: {
        userId,
        jobId: validated.jobId,
        feedback: validated.feedback.trim(),
        pageMarkdown: validated.pageMarkdown,
        domSnapshot: domSnapshotStr,
      },
    });

    await notifyJobFeedback({
      jobTitle: job?.title || 'Unknown Title',
      company: job?.company || 'Unknown Company',
      jobUrl: job?.canonicalUrl || '',
      userEmail: userEmail || userId,
      feedback: validated.feedback.trim(),
      pageMarkdown: validated.pageMarkdown,
      hasSnapshot: Boolean(domSnapshotStr),
    });

    return { success: true, message: 'Feedback saved and team notified' };
  }

  // ---------------------------------------------------------------------------
  // Persistent Job Application Tracking (CORE-002)
  // ---------------------------------------------------------------------------

  @Get('applications')
  @ApiOperation({
    summary: 'List tracked job applications',
    description:
      'Retrieves job applications tracked by the authenticated user with optional status filter.',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['VIEWED', 'SAVED', 'APPLIED', 'INTERVIEWING', 'OFFERED', 'REJECTED'],
  })
  async getApplications(@CurrentUser('id') userId: string, @Query('status') status?: string) {
    const applications = await this.prisma.jobApplication.findMany({
      where: {
        userId,
        ...(status ? { status } : {}),
      },
      include: {
        job: true,
      },
      orderBy: { updatedAt: 'desc' },
    });

    return applications;
  }

  @Post('applications')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary: 'Track a job application',
    description: 'Saves or updates application status for a specific job.',
  })
  async trackApplication(@CurrentUser('id') userId: string, @Body() body: TrackApplicationDto) {
    const validated = TrackApplicationSchema.parse(body);

    const job = await this.prisma.job.findUnique({
      where: { id: validated.jobId },
    });

    if (!job) {
      throw new NotFoundException(`Job with ID "${validated.jobId}" not found`);
    }
    this.assertJobAccessible(job, userId);

    // Monotonic safeguard: viewing an already tracked/applied role never downgrades its pipeline stage.
    if (validated.status === 'VIEWED') {
      const existing = await this.prisma.jobApplication.findUnique({
        where: {
          userId_jobId: {
            userId,
            jobId: validated.jobId,
          },
        },
        include: {
          job: true,
        },
      });
      if (existing) {
        return existing;
      }
    }

    const application = await this.prisma.jobApplication.upsert({
      where: {
        userId_jobId: {
          userId,
          jobId: validated.jobId,
        },
      },
      create: {
        userId,
        jobId: validated.jobId,
        status: validated.status ?? 'SAVED',
        notes: validated.notes,
        appliedAt: validated.appliedAt
          ? new Date(validated.appliedAt)
          : validated.status === 'APPLIED'
            ? new Date()
            : null,
      },
      update: {
        ...(validated.status ? { status: validated.status } : {}),
        ...(validated.notes !== undefined ? { notes: validated.notes } : {}),
        ...(validated.appliedAt !== undefined
          ? { appliedAt: validated.appliedAt ? new Date(validated.appliedAt) : null }
          : validated.status === 'APPLIED'
            ? { appliedAt: new Date() }
            : {}),
      },
      include: {
        job: true,
      },
    });

    return application;
  }

  @Patch('applications/:id')
  @ApiOperation({
    summary: 'Update tracked application status or notes',
    description: 'Updates application tracking metadata such as status, notes, or appliedAt date.',
  })
  async updateApplication(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() body: UpdateApplicationDto,
  ) {
    const validated = UpdateApplicationSchema.parse(body);

    const existing = await this.prisma.jobApplication.findUnique({
      where: { id },
    });

    if (!existing || existing.userId !== userId) {
      throw new NotFoundException(`Application with ID "${id}" not found`);
    }

    const updated = await this.prisma.jobApplication.update({
      where: { id },
      data: {
        ...(validated.status ? { status: validated.status } : {}),
        ...(validated.notes !== undefined ? { notes: validated.notes } : {}),
        ...(validated.appliedAt !== undefined
          ? { appliedAt: validated.appliedAt ? new Date(validated.appliedAt) : null }
          : validated.status === 'APPLIED' && !existing.appliedAt
            ? { appliedAt: new Date() }
            : {}),
      },
      include: {
        job: true,
      },
    });

    return updated;
  }

  @Delete('applications/:id')
  @ApiOperation({
    summary: 'Remove tracked application',
    description: 'Deletes a job application record from candidate tracker.',
  })
  async deleteApplication(@CurrentUser('id') userId: string, @Param('id') id: string) {
    const existing = await this.prisma.jobApplication.findUnique({
      where: { id },
    });

    if (!existing || existing.userId !== userId) {
      throw new NotFoundException(`Application with ID "${id}" not found`);
    }

    await this.prisma.jobApplication.delete({
      where: { id },
    });

    return { success: true };
  }

  // ---------------------------------------------------------------------------
  // Genuine AI Tailored Application Pitch (CORE-003)
  // ---------------------------------------------------------------------------

  @Post(':id/tailor-pitch')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({
    summary: 'Generate genuine AI tailored application pitch',
    description:
      'Synthesizes a 2-paragraph bespoke application pitch grounded in candidate verified CV and experience notes using LlmHarness.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  async tailorPitch(
    @CurrentUser('id') userId: string,
    @Param('id') jobId: string,
  ): Promise<TailoredPitchResponseDto> {
    const job = await this.prisma.job.findUnique({
      where: { id: jobId },
    });

    if (!job) {
      throw new NotFoundException(`Job with ID "${jobId}" not found`);
    }
    this.assertJobAccessible(job, userId);

    // Load candidate profile context (CV text & experiences)
    const profile = await this.prisma.userProfile.findUnique({
      where: { id: userId },
      include: {
        user: {
          select: {
            documents: { where: { isPrimary: true }, take: 1 },
            experiences: { take: 5, orderBy: { displayOrder: 'asc' } },
          },
        },
      },
    });

    const candidateContext: CandidateTailoringContext = {
      userId,
      name: profile?.name || 'Candidate',
      headline: profile?.headline,
      bio: profile?.bio,
      targetTitles: profile?.targetTitles ? JSON.parse(profile.targetTitles) : [],
      skills: profile?.skills ? JSON.parse(profile.skills) : [],
      cvText: profile?.user?.documents[0]?.extractedText,
      experienceNotes: (profile?.user?.experiences ?? [])
        .map((e) => e.notes)
        .filter((n): n is string => Boolean(n)),
    };

    const systemPrompt = buildTailoringSystemPrompt();
    const userPrompt = buildTailoringUserPrompt(
      {
        title: job.title,
        company: job.company,
        descriptionSnippet: job.description,
      },
      candidateContext,
    );

    const TailoredPitchSchema = z.object({
      pitchMarkdown: z.string().min(1),
      keyStrengths: z.array(z.string()).default([]),
    });

    const result = await this.llmHarness.generateStructured({
      systemPrompt,
      userPrompt,
      schema: TailoredPitchSchema,
      temperature: 0.3,
    });

    return {
      jobId,
      pitchMarkdown: result.pitchMarkdown,
      keyStrengths: result.keyStrengths,
    };
  }
}
