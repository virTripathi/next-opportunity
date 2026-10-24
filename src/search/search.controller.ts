import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { SearchService } from './search.service';
import { JobsService } from '../jobs/jobs.service';
import { NotFoundError } from '../common/errors';
import { RankingQueue } from '../ranking/queue/ranking-queue.interface';
import { RankingWorkerService } from '../ranking/queue/ranking-worker.service';
import { Roles } from '../auth/decorators/auth.decorators';

/**
 * SearchController — HTTP entry point for triggering and inspecting searches.
 *
 * Bound to /search. The application listens on loopback by default.
 */
@Controller('search')
export class SearchController {
  private readonly logger = new Logger(SearchController.name);

  constructor(
    private readonly searchService: SearchService,
    private readonly jobsService: JobsService,
    private readonly rankingQueue: RankingQueue,
    private readonly rankingWorkerService: RankingWorkerService,
  ) {}

  /**
   * POST /search/run
   * Triggers a job-search run using the default (or specified) preferences.
   * Returns a summary with counts for discovered, new, and duplicate jobs.
   */
  @Post('run')
  @HttpCode(HttpStatus.OK)
  async runSearch(@Body() body: { preferencesId?: string } = {}) {
    this.logger.log('Search run requested');
    return this.searchService.runSearch(body.preferencesId);
  }

  /**
   * GET /search/runs
   * Returns recent search run records (newest first).
   */
  @Get('runs')
  async getRecentRuns(@Query('limit') limit?: string) {
    const parsedLimit = limit ? parseInt(limit, 10) : 10;
    return this.searchService.getRecentRuns(isNaN(parsedLimit) ? 10 : parsedLimit);
  }

  /**
   * GET /search/jobs
   * Returns persisted jobs (newest first, max 50 per page).
   */
  @Get('jobs')
  async getJobs(@Query('limit') limit?: string, @Query('offset') offset?: string) {
    const parsedLimit = limit ? parseInt(limit, 10) : 50;
    const parsedOffset = offset ? parseInt(offset, 10) : 0;
    return this.jobsService.findAll({
      limit: isNaN(parsedLimit) ? 50 : parsedLimit,
      offset: isNaN(parsedOffset) ? 0 : parsedOffset,
    });
  }

  /**
   * GET /search/jobs/:id
   * Returns a single persisted job by ID.
   */
  @Get('jobs/:id')
  async getJobById(@Param('id') id: string) {
    try {
      return await this.jobsService.findById(id);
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
  async getRankingStatus() {
    return this.rankingQueue.getStatus();
  }

  /**
   * POST /search/ranking/process
   * Manually triggers the worker to process a batch of unranked jobs.
   * Restricted to admin users to prevent resource exhaustion / DoS (OWASP A04).
   */
  @Roles('admin')
  @Post('ranking/process')
  @HttpCode(HttpStatus.OK)
  async processRankingBatch() {
    const processed = await this.rankingWorkerService.processNextBatch();
    return {
      status: 'ok',
      processed,
    };
  }
}
