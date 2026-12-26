import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Optional,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SearchService } from './search.service';
import { JobsService } from '../jobs/jobs.service';
import { NotFoundError } from '../common/errors';
import { invokeLlmWithHttpErrors } from '../common/llm/llm-error.util';
import {
  parseBooleanParam,
  parseBoundedFloatParam,
  parseBoundedIntParam,
  parseEnumListParam,
  parseEnumParam,
} from '../common/validation/query-params.util';
import {
  POSTED_WITHIN_WINDOWS,
  RANKED_SENIORITY_LEVELS,
  RANKED_WORK_MODES,
} from '@runglane/shared-types';
import { RankingQueue } from '../ranking/queue/ranking-queue.interface';
import { RankingWorkerService } from '../ranking/queue/ranking-worker.service';
import { EmbeddingService } from '../embeddings/embedding.service';
import { HybridSearchRepository } from '../embeddings/hybrid-search.repository';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireStrictJwt, Roles } from '../auth/decorators/auth.decorators';
import {
  JobRecordDto,
  RankedJobScoreDto,
  RankingProcessResultDto,
  RankingQueueStatusDto,
  RunSearchDto,
  SearchRunRecordDto,
  SearchRunSummaryDto,
} from './dto/search.dto';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';
import { Throttle } from '@nestjs/throttler';

/**
 * SearchController — HTTP entry point for triggering and inspecting searches.
 *
 * Bound to /search. The application listens on loopback by default.
 */
@ApiTags('Search & Ranking')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('search')
export class SearchController {
  private readonly logger = new Logger(SearchController.name);

  constructor(
    private readonly searchService: SearchService,
    private readonly jobsService: JobsService,
    private readonly rankingQueue: RankingQueue,
    private readonly rankingWorkerService: RankingWorkerService,
    @Optional() private readonly embeddingService?: EmbeddingService,
    @Optional() private readonly hybridSearch?: HybridSearchRepository,
  ) {}

  /**
   * POST /search/run
   * Triggers a job-search run using the default (or specified) preferences.
   * Returns a summary with counts for discovered, new, and duplicate jobs.
   */
  @Post('run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Trigger job search run',
    description:
      'Orchestrates ingestion across all enabled job connectors, normalizes jobs, deduplicates them, and enqueues newly discovered jobs for AI scoring.',
  })
  @ApiBody({ type: RunSearchDto, required: false })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Search run execution summary',
    type: SearchRunSummaryDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async runSearch(@CurrentUser('id') userId: string, @Body() body: RunSearchDto = {}) {
    this.logger.log('Search run requested');
    return this.searchService.runSearch(body.preferencesId, userId);
  }

  /**
   * GET /search/runs
   * Returns recent search run records (newest first).
   */
  @Get('runs')
  @ApiOperation({
    summary: 'List recent search runs',
    description:
      'Retrieves historical job search runs, their execution statuses, and metric counters.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    example: 10,
    description: 'Maximum runs to fetch (default: 10, max: 50)',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'List of search run records',
    type: SearchRunRecordDto,
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getRecentRuns(@CurrentUser('id') userId: string, @Query('limit') limit?: string) {
    const parsedLimit = parseBoundedIntParam(limit, {
      name: 'limit',
      defaultValue: 10,
      min: 1,
      max: 50,
    });
    return this.searchService.getRecentRuns(parsedLimit, userId);
  }

  /**
   * GET /search/ranked
   * Returns scored jobs ordered by AI match score descending, newest postedAt (nulls last), then scoredAt descending.
   */
  @Get('ranked')
  @ApiOperation({
    summary: 'List ranked jobs',
    description:
      'Retrieves scored jobs ordered by AI match score descending, newest postedAt (nulls last), then scoredAt descending, with total count metadata.',
  })
  @ApiQuery({
    name: 'minScore',
    required: false,
    type: Number,
    example: 0.5,
    description: 'Minimum AI match score (0.0 to 1.0)',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    example: 20,
    description: 'Number of ranked jobs to return (default: 20, max: 100)',
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    type: Number,
    example: 0,
    description: 'Pagination offset (default: 0)',
  })
  @ApiQuery({
    name: 'workModes',
    required: false,
    type: String,
    example: 'remote,hybrid',
    description: 'Comma-separated work modes filter (remote, hybrid, onsite)',
  })
  @ApiQuery({
    name: 'seniority',
    required: false,
    type: String,
    example: 'senior,lead',
    description: 'Comma-separated seniority levels filter (entry, mid, senior, lead)',
  })
  @ApiQuery({
    name: 'postedWithin',
    required: false,
    enum: ['24h', '7d', '30d'],
    description: 'Filter to jobs posted within the specified window',
  })
  @ApiQuery({
    name: 'confirmedSponsorOnly',
    required: false,
    type: Boolean,
    example: false,
    description: 'When true, include only jobs with confirmed visa sponsorship status',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'List of ranked jobs',
    type: RankedJobScoreDto,
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getRankedJobs(
    @CurrentUser('id') userId: string,
    @Query('minScore') minScore?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('workModes') workModes?: string | string[],
    @Query('seniority') seniority?: string | string[],
    @Query('postedWithin') postedWithin?: string,
    @Query('confirmedSponsorOnly') confirmedSponsorOnly?: string,
  ) {
    const parsedMinScore = parseBoundedFloatParam(minScore, {
      name: 'minScore',
      min: 0,
      max: 1,
    });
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
    const parsedWorkModes = parseEnumListParam(workModes, {
      name: 'workModes',
      allowed: RANKED_WORK_MODES,
    });
    const parsedSeniority = parseEnumListParam(seniority, {
      name: 'seniority',
      allowed: RANKED_SENIORITY_LEVELS,
    });
    const parsedPostedWithin = parseEnumParam(postedWithin, {
      name: 'postedWithin',
      allowed: POSTED_WITHIN_WINDOWS,
    });
    const parsedConfirmedSponsorOnly = parseBooleanParam(
      confirmedSponsorOnly,
      'confirmedSponsorOnly',
    );

    const page = await this.jobsService.findRanked({
      userId,
      minScore: parsedMinScore,
      ...(parsedWorkModes ? { workModes: parsedWorkModes } : {}),
      ...(parsedSeniority ? { seniority: parsedSeniority } : {}),
      ...(parsedPostedWithin ? { postedWithin: parsedPostedWithin } : {}),
      ...(parsedConfirmedSponsorOnly ? { confirmedSponsorOnly: true } : {}),
      limit: parsedLimit,
      offset: parsedOffset,
    });

    return {
      data: page.items,
      meta: {
        total: page.total,
        limit: page.limit,
        offset: page.offset,
        hasMore: page.hasMore,
      },
    };
  }

  /**
   * GET /search/ranked/facets
   * Returns unfiltered global facet counts across the user's latest ranked jobs.
   */
  @Get('ranked/facets')
  @ApiOperation({
    summary: 'Get ranked job filter facet counts',
    description:
      'Returns global counts across the authenticated user latest ranked jobs so empty filters can be hidden.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Facet counts for ranked job filters',
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getRankedJobFacets(@CurrentUser('id') userId: string) {
    return this.jobsService.getRankedFacets(userId);
  }

  /**
   * GET /search/jobs
   * Returns persisted jobs (newest first, max 50 per page).
   */
  @Get('jobs')
  @ApiOperation({
    summary: 'List persisted jobs',
    description: 'Returns canonical deduplicated jobs with optional pagination.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    example: 50,
    description: 'Number of jobs to return (default: 50)',
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    type: Number,
    example: 0,
    description: 'Offset position for pagination (default: 0)',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'List of jobs',
    type: JobRecordDto,
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getJobs(
    @CurrentUser('id') userId: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const parsedLimit = parseBoundedIntParam(limit, {
      name: 'limit',
      defaultValue: 50,
      min: 1,
      max: 200,
    });
    const parsedOffset = parseBoundedIntParam(offset, {
      name: 'offset',
      defaultValue: 0,
      min: 0,
      max: 100_000,
    });
    return this.jobsService.findAll({
      limit: parsedLimit,
      offset: parsedOffset,
      userId,
    });
  }

  /**
   * GET /search/jobs/:id/detail
   * Returns a hydrated job view (job, latest score, and application state).
   */
  @Get('jobs/:id/detail')
  @ApiOperation({
    summary: 'Get hydrated job detail',
    description:
      'Retrieves full job details alongside the authenticated user ranking and application state.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Job not found', 'NOT_FOUND')
  async getJobDetail(@Param('id') id: string, @CurrentUser('id') userId: string) {
    try {
      return await this.jobsService.findDetailById(id, userId);
    } catch (err) {
      if (err instanceof NotFoundError) {
        throw new NotFoundException(err.message);
      }
      throw err;
    }
  }

  /**
   * POST /search/jobs/:id/rerank
   * Normalizes stale job metadata and re-evaluates fit score against the user profile.
   */
  @Post('jobs/:id/rerank')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Re-evaluate job fit score',
    description:
      'Cleans job description/metadata and recomputes AI match score against the authenticated user profile and preferences.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Job not found', 'NOT_FOUND')
  async rerankJob(@Param('id') id: string, @CurrentUser('id') userId: string) {
    const reranked = await invokeLlmWithHttpErrors(this.logger, 'ranking', 'Job reranking', () =>
      this.rankingWorkerService.rerankJob(id, userId),
    );
    if (!reranked) {
      throw new NotFoundException(`Job with ID ${id} not found`);
    }
    return this.jobsService.findDetailById(id, userId);
  }

  /**
   * POST /search/jobs/:id/report
   * Lazily generates and persists the structured Fit & Strategy reportData for a ranked job.
   */
  @Post('jobs/:id/report')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Generate structured fit report',
    description:
      'Generates and stores the detailed Fit & Strategy reportData on demand for an already-scored job.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Job not found', 'NOT_FOUND')
  async generateJobReport(@Param('id') id: string, @CurrentUser('id') userId: string) {
    const generated = await invokeLlmWithHttpErrors(
      this.logger,
      'ranking',
      'Fit report generation',
      () => this.rankingWorkerService.generateJobReport(id, userId),
    );
    if (!generated) {
      throw new NotFoundException(`Job with ID ${id} not found`);
    }
    return this.jobsService.findDetailById(id, userId);
  }

  /**
   * GET /search/jobs/:id/similar
   * Hybrid BM25 (tsvector) + pgvector (halfvec HNSW) Reciprocal Rank Fusion similarity lookup.
   */
  @Get('jobs/:id/similar')
  @ApiOperation({
    summary: 'Find similar jobs via hybrid search',
    description:
      'Combines PostgreSQL tsvector lexical ranking with pgvector halfvec cosine similarity using Reciprocal Rank Fusion (falls back to lexical-only when embeddings are unavailable).',
  })
  @ApiParam({ name: 'id', description: 'Source job UUID' })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 10 })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Job not found', 'NOT_FOUND')
  async getSimilarJobs(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @Query('limit') limit?: string,
  ) {
    const job = await this.jobsService.findById(id, userId).catch((err) => {
      if (err instanceof NotFoundError) {
        throw new NotFoundException(err.message);
      }
      throw err;
    });
    if (!this.hybridSearch) {
      return { mode: 'lexical' as const, items: [] };
    }
    const parsedLimit = parseBoundedIntParam(limit, {
      name: 'limit',
      defaultValue: 10,
      min: 1,
      max: 25,
    });
    const queryText = `${job.title} ${job.company} ${job.description ?? ''}`.trim().slice(0, 4000);
    const embedded = this.embeddingService
      ? await this.embeddingService.embedText(queryText)
      : null;
    return this.hybridSearch.findHybridSimilarJobs({
      userId,
      excludeJobId: job.id,
      queryText: `${job.title} ${job.company}`.trim(),
      queryVector: embedded?.values ?? null,
      embeddingModel: embedded?.model ?? null,
      limit: parsedLimit,
    });
  }

  /**
   * GET /search/jobs/:id
   * Returns a single persisted job by ID.
   */
  @Get('jobs/:id')
  @ApiOperation({
    summary: 'Get job by ID',
    description: 'Retrieves a single persisted job by its unique identifier.',
  })
  @ApiParam({ name: 'id', description: 'Job UUID' })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Job details',
    type: JobRecordDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Job not found', 'NOT_FOUND')
  async getJobById(@Param('id') id: string, @CurrentUser('id') userId: string) {
    try {
      return await this.jobsService.findById(id, userId);
    } catch (err) {
      if (err instanceof NotFoundError) {
        throw new NotFoundException(err.message);
      }
      throw err;
    }
  }

  /**
   * GET /search/ranking/status
   * Returns current background ranking queue status.
   */
  @Get('ranking/status')
  @ApiOperation({
    summary: 'Get AI ranking queue status',
    description:
      'Returns active statistics on pending jobs, in-flight model rankings, and dead-letter tasks.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Queue metrics',
    type: RankingQueueStatusDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getRankingStatus() {
    return this.rankingQueue.getStatus();
  }

  /**
   * POST /search/ranking/process-user
   * Processes a batch of queued Stage 2 ranking tasks scoped strictly to the authenticated user.
   */
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('ranking/process-user')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Process queued ranking batch for current user',
    description:
      'Processes queued background scoring tasks belonging strictly to the authenticated candidate without touching global backfill or other users.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'User batch execution result',
    type: RankingProcessResultDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async processUserRankingBatch(@CurrentUser('id') userId: string) {
    const processed = await this.rankingWorkerService.processUserBatch(userId);
    return {
      status: 'ok',
      processed,
    };
  }

  /**
   * POST /search/ranking/process
   * Manually triggers the worker to process a batch of unranked jobs.
   * Restricted to admin users to prevent resource exhaustion / DoS (OWASP A04).
   */
  @Roles('admin')
  @Post('ranking/process')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Process batch of unranked jobs (Admin only)',
    description:
      'Manually triggers background LLM scoring worker to rank the next batch of unranked jobs against candidate profile.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Batch execution result',
    type: RankingProcessResultDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.FORBIDDEN, 'Admin privileges required', 'FORBIDDEN')
  async processRankingBatch() {
    const processed = await this.rankingWorkerService.processNextBatch();
    return {
      status: 'ok',
      processed,
    };
  }
}
