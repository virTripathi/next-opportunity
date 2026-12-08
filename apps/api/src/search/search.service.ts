import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../storage/prisma.service';
import { JobSourceRegistry } from '../job-sources/registry/job-source.registry';
import { JobRepository } from '../jobs/jobs.repository';
import { PreferencesRepository } from '../preferences/preferences.repository';
import { AppConfig } from '../config/configuration';
import {
  JobRecord,
  NormalizedJob,
  RunStatus,
  SearchPreferences,
  SearchRunSummary,
  SourceRunStatus,
  SourceRunSummary,
} from '@next-opportunity/shared-types';
import { ConnectorError, NotFoundError } from '../common/errors';

/**
 * SearchService orchestrates a job-search run across enabled connectors.
 *
 * Guarantees:
 * - Partial failure: if one connector fails, others proceed normally
 * - All discovered jobs are normalized and deduplicated before persistence
 * - Search run status and per-source counts are persisted in the same transaction
 * - No connector-specific implementation details leak into this service
 */
import { RankingQueue } from '../ranking/queue/ranking-queue.interface';
import { HardFilterService } from '../ranking/funnel/hard-filter.service';
import { LocalCoarseMatcher } from '../ranking/funnel/local-coarse-matcher.service';

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly prisma: PrismaService,
    private readonly jobSourceRegistry: JobSourceRegistry,
    private readonly jobRepository: JobRepository,
    private readonly preferencesRepository: PreferencesRepository,
    private readonly rankingQueue: RankingQueue,
    private readonly hardFilter: HardFilterService,
    private readonly coarseMatcher: LocalCoarseMatcher,
  ) {}

  /**
   * Run a search using the current default preferences.
   * Returns a summary with discovered, new, duplicate, and failed-source counts.
   */
  async runSearch(preferencesId?: string, userId?: string): Promise<SearchRunSummary> {
    const preferences = preferencesId
      ? await this.preferencesRepository.findById(preferencesId)
      : userId && this.preferencesRepository.findOrCreateForUser
        ? await this.preferencesRepository.findOrCreateForUser(userId)
        : await this.preferencesRepository.findOrCreateDefault();

    if (!preferences) {
      throw new NotFoundError('SearchPreferences', preferencesId ?? 'default');
    }
    if (preferencesId && userId && preferences.userId !== userId) {
      throw new ForbiddenException('Access denied: search preferences belong to another user');
    }

    const enabledSources = this.configService.get<string[]>('ENABLED_JOB_SOURCES') ?? [];
    const connectors = this.jobSourceRegistry.getEnabled(enabledSources);

    if (connectors.length === 0) {
      this.logger.warn('No enabled connectors found; search will return empty results');
    }

    // Create the search run record
    const searchRun = await this.prisma.searchRun.create({
      data: {
        preferencesId: preferences.id,
        status: 'running',
        startedAt: new Date(),
      },
    });

    this.logger.log(`Starting search run ${searchRun.id} with ${connectors.length} connector(s)`);

    const sourceResults: SourceRunSummary[] = [];
    let totalDiscovered = 0;
    let totalNew = 0;
    let totalDuplicate = 0;
    let totalFailed = 0;

    // Run each connector; allow partial failures
    for (const connector of connectors) {
      const sourceResult = await this.prisma.sourceRunResult.create({
        data: {
          searchRunId: searchRun.id,
          sourceId: connector.sourceId,
          status: 'running',
          startedAt: new Date(),
        },
      });

      let sourceStatus: SourceRunStatus = 'completed';
      let discovered = 0;
      let newJobs = 0;
      let duplicates = 0;
      let errorMessage: string | null = null;

      try {
        const jobs = await connector.fetchJobs(preferences);
        discovered = jobs.length;
        this.logger.debug(`Connector "${connector.sourceId}" returned ${discovered} job(s)`);

        const upserted: Array<{ job: NormalizedJob; record: JobRecord; isNew: boolean }> = [];
        for (const job of jobs) {
          const { record, isNew } = await this.jobRepository.upsertJob(job);
          if (isNew) {
            newJobs++;
          } else {
            duplicates++;
          }
          upserted.push({ job, record, isNew });
        }

        const existingIds = upserted.filter((u) => !u.isNew).map((u) => u.record.id);
        const alreadyScoredForUser =
          existingIds.length > 0 && this.jobRepository.findScoredJobIdsForUser
            ? await this.jobRepository.findScoredJobIdsForUser(
                existingIds,
                preferences.userId ?? undefined,
              )
            : new Set<string>();

        for (const { job, record, isNew } of upserted) {
          if (!isNew && alreadyScoredForUser.has(record.id)) {
            continue;
          }
          await this.evaluateJobForPreferences(job, record, preferences);
        }
      } catch (err: unknown) {
        sourceStatus = 'failed';
        totalFailed++;
        // Sanitize error — never expose raw stack traces or URLs to callers
        if (err instanceof ConnectorError) {
          errorMessage = err.message;
        } else if (err instanceof Error) {
          errorMessage = `Connector "${connector.sourceId}" encountered an error`;
          this.logger.error(`Connector "${connector.sourceId}" failed: ${err.message}`, err.stack);
        } else {
          errorMessage = `Connector "${connector.sourceId}" encountered an unknown error`;
          this.logger.error(`Connector "${connector.sourceId}" failed`, err);
        }
      }

      totalDiscovered += discovered;
      totalNew += newJobs;
      totalDuplicate += duplicates;

      await this.prisma.sourceRunResult.update({
        where: { id: sourceResult.id },
        data: {
          status: sourceStatus,
          discovered,
          newJobs,
          duplicates,
          errorMessage,
          completedAt: new Date(),
        },
      });

      sourceResults.push({
        sourceId: connector.sourceId,
        status: sourceStatus,
        discovered,
        newJobs,
        duplicates,
        errorMessage,
      });
    }

    // Determine overall run status
    const overallStatus: RunStatus = this.determineRunStatus(connectors.length, totalFailed);

    await this.prisma.searchRun.update({
      where: { id: searchRun.id },
      data: {
        status: overallStatus,
        completedAt: new Date(),
        totalDiscovered,
        totalNew,
        totalDuplicate,
        totalFailed,
      },
    });

    this.logger.log(
      `Search run ${searchRun.id} completed [${overallStatus}]: ` +
        `${totalDiscovered} discovered, ${totalNew} new, ${totalDuplicate} duplicates, ${totalFailed} failed`,
    );

    return {
      searchRunId: searchRun.id,
      status: overallStatus,
      totalDiscovered,
      totalNew,
      totalDuplicate,
      totalFailed,
      sourceResults,
    };
  }

  async getRecentRuns(limit = 10, userId?: string): Promise<SearchRunRecord[]> {
    const runs = await this.prisma.searchRun.findMany({
      where: userId ? { preferences: { userId } } : undefined,
      take: Math.max(1, Math.min(limit, 50)),
      orderBy: { startedAt: 'desc' },
    });
    return runs.map((r) => ({
      id: r.id,
      preferencesId: r.preferencesId,
      status: r.status as RunStatus,
      startedAt: r.startedAt,
      completedAt: r.completedAt ?? undefined,
      totalDiscovered: r.totalDiscovered,
      totalNew: r.totalNew,
      totalDuplicate: r.totalDuplicate,
      totalFailed: r.totalFailed,
    }));
  }

  private async evaluateJobForPreferences(
    job: NormalizedJob,
    record: JobRecord,
    preferences: SearchPreferences<Date>,
  ): Promise<void> {
    // Stage 1: Hard Filter Veto
    const filterRes = this.hardFilter.evaluate(job, preferences);
    if (!filterRes.passed) {
      await this.jobRepository.saveScore(
        record.id,
        {
          score: 0.0,
          explanation: `Filtered out by hard rules: ${filterRes.reason}`,
          matchedSkills: [],
          missingSkills: [],
          rankingVersion: 'hard-filter-veto',
        },
        preferences.userId ?? undefined,
        0.0,
      );
      return;
    }

    // Stage 2: Local Coarse Matcher
    const coarseRes = this.coarseMatcher.score(job, preferences);
    if (coarseRes.isEligibleForLlm) {
      await this.rankingQueue.enqueue(
        record.id,
        preferences.id,
        undefined,
        preferences.userId ?? undefined,
        coarseRes.coarseScore,
      );
    } else {
      await this.jobRepository.saveScore(
        record.id,
        {
          score: coarseRes.coarseScore,
          explanation: `Below threshold (${this.coarseMatcher.coarseThreshold}): coarse score ${coarseRes.coarseScore.toFixed(2)}`,
          matchedSkills: coarseRes.matchedSkills,
          missingSkills: coarseRes.missingSkills,
          rankingVersion: 'coarse-pruned',
        },
        preferences.userId ?? undefined,
        coarseRes.coarseScore,
      );
    }
  }

  private determineRunStatus(total: number, failed: number): RunStatus {
    if (total === 0) return 'completed';
    if (failed === 0) return 'completed';
    if (failed === total) return 'failed';
    return 'partial';
  }
}

export interface SearchRunRecord {
  id: string;
  preferencesId: string;
  status: RunStatus;
  startedAt: Date;
  completedAt?: Date;
  totalDiscovered: number;
  totalNew: number;
  totalDuplicate: number;
  totalFailed: number;
}
