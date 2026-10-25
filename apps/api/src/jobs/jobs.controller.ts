import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JobRepository } from './jobs.repository';
import { RankingService } from '../ranking/ranking.service';
import { PreferencesRepository } from '../preferences/preferences.repository';
import { PrismaService } from '../storage/prisma.service';
import { ExtensionIngestDto, ExtensionIngestSchema } from './dto/extension-ingest.dto';
import {
  ExtensionIngestResponse,
  NormalizedJob,
} from '@next-opportunity/shared-types';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';
import { CandidateRankingContext, RankingResult } from '../ranking/contracts/ranking-provider';
import { DocumentsService } from '../documents/documents.service';

@ApiTags('Jobs')
@ApiBearerAuth('bearerAuth')
@Controller('jobs')
export class JobsController {
  private readonly logger = new Logger(JobsController.name);

  constructor(
    private readonly jobRepository: JobRepository,
    private readonly rankingService: RankingService,
    private readonly preferencesRepository: PreferencesRepository,
    private readonly prisma: PrismaService,
    private readonly documentsService: DocumentsService,
  ) {}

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
  @ApiStandardErrorResponse(HttpStatus.BAD_REQUEST, 'Validation error on input payload', 'BAD_REQUEST')
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async ingestUserJob(
    @CurrentUser('id') userId: string,
    @Body() body: ExtensionIngestDto,
  ): Promise<ExtensionIngestResponse> {
    const validated = ExtensionIngestSchema.parse(body);

    const normalizedJob: NormalizedJob = {
      sourceId: 'extension',
      sourceJobId: null,
      ownerUserId: userId,
      canonicalUrl: validated.canonicalUrl,
      applyUrl: validated.applyUrl ?? null,
      rawSalary: validated.rawSalary ?? null,
      company: validated.company.trim(),
      title: validated.title.trim(),
      description: validated.description?.trim() ?? null,
      location: validated.location?.trim() ?? null,
      workMode: validated.workMode ?? null,
      employmentType: validated.employmentType ?? null,
      seniority: validated.seniority ?? null,
      postedAt: validated.postedAt ? new Date(validated.postedAt) : new Date(),
    };

    // 1. Upsert job into database with ownerUserId scoping
    const { record, isNew } = await this.jobRepository.upsertJob(normalizedJob);

    // 2. Load preferences for this user
    let prefs = this.preferencesRepository.findOrCreateForUser
      ? await this.preferencesRepository.findOrCreateForUser(userId)
      : await this.preferencesRepository.findOrCreateDefault();

    if (!prefs) {
      prefs = await this.preferencesRepository.findOrCreateDefault();
    }

    // 3. Load candidate profile context (headline, bio, primary CV text)
    let candidateContext: CandidateRankingContext | undefined;
    const profile = await this.prisma.userProfile.findFirst({
      where: { OR: [{ id: userId }, { userId }] },
      include: {
        documents: { where: { isPrimary: true }, take: 1 },
        experiences: { take: 5, orderBy: { displayOrder: 'asc' } },
      },
    });

    if (profile) {
      candidateContext = {
        userId: profile.userId ?? profile.id,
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
        cvText: profile.documents[0]?.extractedText,
        experienceNotes: profile.experiences
          .map((e) => e.notes)
          .filter((n): n is string => Boolean(n)),
      };
    }

    // 4. Compute real-time AI match score
    let rankingResult: RankingResult | null = null;
    try {
      rankingResult = await this.rankingService.rankJob(normalizedJob, prefs, candidateContext);

      // Save strategy report to user's connected storage (Google Drive or Local)
      if (rankingResult && rankingResult.reportMarkdown) {
        try {
          const filename =
            rankingResult.suggestedFilename ||
            `${record.company}_${record.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.md`;
          const storageRes = await this.documentsService.saveCareerStrategyReport(
            userId,
            { id: record.id, title: record.title, company: record.company },
            filename,
            rankingResult.reportMarkdown,
          );
          rankingResult.reportStorageProvider = storageRes.storageProvider;
          rankingResult.reportStorageKey = storageRes.storageKey;
          rankingResult.reportWebViewUrl = storageRes.webViewUrl;
        } catch (saveDocErr: any) {
          this.logger.warn(`Could not save report file to storage: ${saveDocErr.message}`);
        }
      }

      await this.jobRepository.saveScore(record.id, rankingResult, userId);
    } catch (err: any) {
      this.logger.warn(`Could not compute ranking for user job ${record.id}: ${err.message}`);
    }

    return {
      success: true,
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
      message: isNew ? 'Job saved and ranked successfully' : 'Job updated and re-ranked successfully',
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
}
