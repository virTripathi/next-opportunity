import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { JobRepository } from '../../jobs/jobs.repository';
import { PreferencesRepository } from '../../preferences/preferences.repository';
import { RankingService } from '../ranking.service';
import { RankingQueue } from './ranking-queue.interface';
import { RequestContext } from '../../common/context/request-context';

/**
 * RankingWorkerService — background queue worker that processes unranked jobs every minute.
 *
 * Responsibilities:
 * - Periodically scans DB for unranked jobs and enqueues them into RankingQueue
 * - Dequeues tasks from RankingQueue and processes them via RankingService
 * - DB is strictly used to get and update jobs and their rank
 * - Manages concurrency so runs never overlap
 * - Cleans up background timers gracefully on module shutdown
 */
@Injectable()
export class RankingWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RankingWorkerService.name);
  private timer: NodeJS.Timeout | null = null;
  private initialTimeout: NodeJS.Timeout | null = null;
  private isProcessing = false;

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly queue: RankingQueue,
    private readonly jobRepository: JobRepository,
    private readonly preferencesRepository: PreferencesRepository,
    private readonly rankingService: RankingService,
  ) {}

  onModuleInit(): void {
    const isEnabled = this.configService.get('RANKING_WORKER_ENABLED', { infer: true });
    const isTest = this.configService.get('NODE_ENV', { infer: true }) === 'test';

    if (!isEnabled || isTest) {
      this.logger.log('Ranking background worker timer is disabled/inactive.');
      return;
    }

    const intervalMs = this.configService.get('RANKING_WORKER_INTERVAL_MS', { infer: true });
    this.logger.log(
      `Starting ranking background worker (interval: ${intervalMs}ms, batch size: ${this.batchSize})`,
    );

    // Initial run shortly after startup (after connectors & migrations are ready)
    this.initialTimeout = setTimeout(() => {
      this.processNextBatch().catch((err) =>
        this.logger.error(`Initial ranking worker run failed: ${err.message}`, err.stack),
      );
    }, 2000);

    // Periodic schedule
    this.timer = setInterval(() => {
      this.processNextBatch().catch((err) =>
        this.logger.error(`Scheduled ranking worker run failed: ${err.message}`, err.stack),
      );
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.initialTimeout) {
      clearTimeout(this.initialTimeout);
      this.initialTimeout = null;
    }
    this.logger.log('Ranking background worker stopped.');
  }

  get batchSize(): number {
    return this.configService.get('RANKING_WORKER_BATCH_SIZE', { infer: true });
  }

  /**
   * Main worker tick:
   * 1. Backfills unranked jobs from DB into queue
   * 2. Dequeues ready tasks
   * 3. Ranks each job and saves the score to DB
   */
  async processNextBatch(): Promise<number> {
    if (this.isProcessing) {
      this.logger.debug('Ranking worker is already processing a batch; skipping tick.');
      return 0;
    }

    this.isProcessing = true;
    let processedCount = 0;

    try {
      // 1. Discover unranked jobs from DB and feed the queue
      const unranked = await this.jobRepository.findUnranked(this.batchSize * 2);
      for (const job of unranked) {
        if (!this.queue.isQueued(job.id)) {
          await this.queue.enqueue(job.id);
        }
      }

      // 2. Pull next ready tasks from the queue
      const tasks = await this.queue.dequeue(this.batchSize);
      if (tasks.length === 0) {
        return 0;
      }

      this.logger.log(`Processing batch of ${tasks.length} ranking task(s)...`);

      // 3. Process each task inside its dedicated RequestContext
      for (const task of tasks) {
        const traceId = task.traceId || RequestContext.generateTraceId('rank');

        await RequestContext.run({ traceId, source: 'worker' }, async () => {
          try {
            const job = await this.jobRepository.findById(task.jobId);
            if (!job) {
              this.logger.warn(`Job "${task.jobId}" no longer exists in DB; completing task.`);
              await this.queue.complete(task);
              return;
            }

            const preferences = task.preferencesId
              ? await this.preferencesRepository.findById(task.preferencesId)
              : await this.preferencesRepository.findOrCreateDefault();

            if (!preferences) {
              throw new Error(`Preferences "${task.preferencesId ?? 'default'}" not found`);
            }

            const rankingResult = await this.rankingService.rankJob(job, preferences);
            await this.jobRepository.saveScore(task.jobId, rankingResult);
            await this.queue.complete(task);

            processedCount++;
            this.logger.log(
              `Ranked job "${job.title}" (${job.company}) -> score: ${rankingResult.score.toFixed(2)} [${rankingResult.rankingVersion}]`,
            );
          } catch (err: unknown) {
            const error = err instanceof Error ? err : new Error(String(err));
            this.logger.warn(`Error ranking job "${task.jobId}": ${error.message}`);
            await this.queue.retry(task, error);
          }
        });
      }
    } finally {
      this.isProcessing = false;
    }

    return processedCount;
  }
}
