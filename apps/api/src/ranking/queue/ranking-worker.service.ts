import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { JobRepository } from '../../jobs/jobs.repository';
import { PreferencesRepository } from '../../preferences/preferences.repository';
import { RankingService } from '../ranking.service';
import { RankingQueue } from './ranking-queue.interface';
import { RequestContext } from '../../common/context/request-context';

import { HardFilterService } from '../funnel/hard-filter.service';
import { LocalCoarseMatcher } from '../funnel/local-coarse-matcher.service';
import { PrismaService } from '../../storage/prisma.service';
import { CandidateRankingContext } from '../contracts/ranking-provider';

/**
 * RankingWorkerService — background queue worker that processes unranked jobs with 3-stage funnel.
 *
 * Responsibilities:
 * - Periodically scans DB for unranked jobs, applies Stage 1 & 2 Funnel (Hard Filter & Local Coarse Matcher)
 * - Enqueues qualified candidates into RankingQueue for Stage 3 Deep AI ranking
 * - Injects candidate profile CV & notes into AI prompt for personalized matching
 * - Persists score with userId and coarseScore lineage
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
    private readonly hardFilter: HardFilterService,
    private readonly coarseMatcher: LocalCoarseMatcher,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    const rawEnabled = this.configService.get('RANKING_WORKER_ENABLED', { infer: true });
    const isEnabled = (rawEnabled as unknown) === true || (rawEnabled as unknown) === 'true';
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
   * 1. Scans DB for unranked jobs and applies Stage 1 (Hard Filter) & Stage 2 (Local Coarse Matcher)
   * 2. Enqueues eligible candidates into RankingQueue
   * 3. Dequeues ready tasks and processes Stage 3 Deep AI ranking with CV context
   */
  async processNextBatch(): Promise<number> {
    if (this.isProcessing) {
      this.logger.debug('Ranking worker is already processing a batch; skipping tick.');
      return 0;
    }

    this.isProcessing = true;
    let processedCount = 0;

    try {
      // 1. Discover unranked jobs from DB and apply Funnel
      const defaultPrefs = await this.preferencesRepository.findOrCreateDefault();
      const unranked = await this.jobRepository.findUnranked(this.batchSize * 3);

      for (const job of unranked) {
        if (this.queue.isQueued(job.id)) continue;

        // Stage 1: Hard Filter Veto
        const filterRes = this.hardFilter.evaluate(job, defaultPrefs);
        if (!filterRes.passed) {
          await this.jobRepository.saveScore(
            job.id,
            {
              score: 0.0,
              explanation: `Filtered out by hard rules: ${filterRes.reason}`,
              matchedSkills: [],
              missingSkills: [],
              rankingVersion: 'hard-filter-veto',
            },
            defaultPrefs.userId ?? undefined,
            0.0,
          );
          continue;
        }

        // Stage 2: Local Coarse Matcher
        const coarseRes = this.coarseMatcher.score(job, defaultPrefs);
        if (coarseRes.isEligibleForLlm) {
          await this.queue.enqueue(
            job.id,
            defaultPrefs.id,
            undefined,
            defaultPrefs.userId ?? undefined,
            coarseRes.coarseScore,
          );
        } else {
          await this.jobRepository.saveScore(
            job.id,
            {
              score: coarseRes.coarseScore,
              explanation: `Below threshold (${this.coarseMatcher.coarseThreshold}): coarse score ${coarseRes.coarseScore.toFixed(2)}`,
              matchedSkills: coarseRes.matchedSkills,
              missingSkills: coarseRes.missingSkills,
              rankingVersion: 'coarse-pruned',
            },
            defaultPrefs.userId ?? undefined,
            coarseRes.coarseScore,
          );
        }
      }

      // 2. Pull next ready tasks from the queue
      const tasks = await this.queue.dequeue(this.batchSize);
      if (tasks.length === 0) {
        return 0;
      }

      this.logger.log(`Processing batch of ${tasks.length} ranking task(s)...`);

      // 3. Process Stage 3 Deep AI ranking with candidate CV context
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

            // Load candidate profile CV & experience context if userId is present
            let candidateContext: CandidateRankingContext | undefined;
            const targetUserId = task.userId || preferences.userId;

            if (targetUserId) {
              const profile = await this.prisma.userProfile.findUnique({
                where: { id: targetUserId },
                include: {
                  user: {
                    select: {
                      documents: { where: { isPrimary: true }, take: 1 },
                      experiences: {
                        take: 10,
                        orderBy: { displayOrder: 'asc' },
                        select: {
                          startDate: true,
                          endDate: true,
                          isCurrent: true,
                          notes: true,
                        },
                      },
                    },
                  },
                },
              });

              if (profile) {
                let totalExperienceYears = 0;
                for (const exp of profile.user?.experiences ?? []) {
                  if (exp.startDate) {
                    const start = new Date(exp.startDate).getTime();
                    const end = exp.endDate ? new Date(exp.endDate).getTime() : Date.now();
                    const diff = (end - start) / (1000 * 60 * 60 * 24 * 365.25);
                    if (diff > 0) totalExperienceYears += diff;
                  }
                }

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
                  totalExperienceYears:
                    totalExperienceYears > 0
                      ? Number(totalExperienceYears.toFixed(1))
                      : undefined,
                  skillsWithYears: JSON.parse(profile.skills || '[]'),
                };
              }
            }

            const rankingResult = await this.rankingService.rankJob(
              job,
              preferences,
              candidateContext,
            );
            await this.jobRepository.saveScore(
              task.jobId,
              rankingResult,
              targetUserId ?? undefined,
              task.coarseScore,
            );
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
