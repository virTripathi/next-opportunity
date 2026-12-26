import { isBoardSource } from '../../job-sources/boards/providers';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { JobRepository } from '../../jobs/jobs.repository';
import { PreferencesRepository } from '../../preferences/preferences.repository';
import { RankingService } from '../ranking.service';
import { RankingQueue, RankingTask } from './ranking-queue.interface';
import { RequestContext, type RequestStore } from '../../common/context/request-context';
import { ByokKeyInvalidException, ByokKeyRequiredException } from '../../common/errors';
import { BackgroundQuotaService } from '../../common/quota/background-quota.service';

import { JobRecord, NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import {
  extractSalaryFromText,
  inferSeniority,
  inferWorkMode,
  stripHtml,
} from '../../common/text-utils';
import { HardFilterService } from '../funnel/hard-filter.service';
import { LocalCoarseMatcher } from '../funnel/local-coarse-matcher.service';
import { PrismaService } from '../../storage/prisma.service';
import { CandidateRankingContext } from '../contracts/ranking-provider';
import { ModelRanker } from '../model.ranker';
import { computeRankingInputHash, resolveTranslatedDescription } from '../ranking-cache.util';
import { EmbeddingService } from '../../embeddings/embedding.service';
import { HybridSearchRepository } from '../../embeddings/hybrid-search.repository';
import { getNextUtcMidnight, LlmQuotaExceededError } from '../harness/llm-quota-exceeded.error';

/**
 * Computes non-overlapping employment years strictly from job/contract entries.
 */
export function computeMergedExperienceYears(
  experiences: Array<{
    type?: string | null;
    startDate?: Date | string | null;
    endDate?: Date | string | null;
    isCurrent?: boolean | null;
  }>,
  nowMs = Date.now(),
): number | undefined {
  const intervals: Array<[number, number]> = [];
  for (const exp of experiences) {
    const type = (exp.type ?? 'job').toLowerCase();
    if (type === 'project' || type === 'open_source') continue;
    if (!exp.startDate) continue;
    const start = new Date(exp.startDate).getTime();
    const end = exp.isCurrent ? nowMs : exp.endDate ? new Date(exp.endDate).getTime() : nowMs;
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      intervals.push([start, end]);
    }
  }
  if (intervals.length === 0) return undefined;

  intervals.sort((a, b) => a[0] - b[0]);
  let totalMs = 0;
  let [curStart, curEnd] = intervals[0];
  for (let i = 1; i < intervals.length; i++) {
    const [nextStart, nextEnd] = intervals[i];
    if (nextStart <= curEnd) {
      curEnd = Math.max(curEnd, nextEnd);
    } else {
      totalMs += curEnd - curStart;
      curStart = nextStart;
      curEnd = nextEnd;
    }
  }
  totalMs += curEnd - curStart;

  const years = totalMs / (1000 * 60 * 60 * 24 * 365.25);
  return years > 0 ? Number(years.toFixed(1)) : undefined;
}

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
    @Optional() private readonly backgroundQuota?: BackgroundQuotaService,
    @Optional() private readonly modelRanker?: ModelRanker,
    @Optional() private readonly embeddingService?: EmbeddingService,
    @Optional() private readonly hybridSearch?: HybridSearchRepository,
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

    if (this.queue.isPaused()) {
      this.logger.debug('Ranking worker is paused due to quota exhaustion; skipping tick.');
      return 0;
    }

    this.isProcessing = true;
    try {
      // 1. Discover unranked jobs per user (or fallback to global scan when user preferences list is absent)
      const allUserPrefs = this.preferencesRepository.findAllUserPreferences
        ? await this.preferencesRepository.findAllUserPreferences()
        : null;

      if (allUserPrefs && allUserPrefs.length > 0) {
        for (const prefs of allUserPrefs) {
          const targetUserId = prefs.userId ?? undefined;
          const unrankedForUser = await this.jobRepository.findUnranked(
            this.batchSize * 3,
            targetUserId,
          );
          for (const job of unrankedForUser) {
            if (this.queue.isQueued(job.id, targetUserId)) continue;
            await this.evaluateUnrankedJob(job, prefs, targetUserId);
          }
        }
      } else {
        const unranked = await this.jobRepository.findUnranked(this.batchSize * 3);
        let cachedDefaultPrefs: SearchPreferences<Date> | undefined;

        for (const job of unranked) {
          let prefs: SearchPreferences<Date> | null = null;
          if (job.ownerUserId) {
            prefs = this.preferencesRepository.findByUserId
              ? await this.preferencesRepository.findByUserId(job.ownerUserId)
              : null;
          } else {
            if (!cachedDefaultPrefs) {
              cachedDefaultPrefs = await this.preferencesRepository.findOrCreateDefault();
            }
            const hasConfiguredCriteria =
              (cachedDefaultPrefs.skills?.length ?? 0) > 0 ||
              (cachedDefaultPrefs.targetTitles?.length ?? 0) > 0;
            if (cachedDefaultPrefs.userId || hasConfiguredCriteria) {
              prefs = cachedDefaultPrefs;
            }
          }

          if (!prefs) continue;
          const targetUserId = job.ownerUserId ?? prefs.userId ?? undefined;
          if (this.queue.isQueued(job.id, targetUserId)) continue;

          await this.evaluateUnrankedJob(job, prefs, targetUserId);
        }
      }

      // 2. Pull next ready tasks from the queue and score Stage 3
      const tasks = await this.queue.dequeue(this.batchSize);
      return await this.processTasks(tasks);
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Dequeues and processes only tasks belonging to a single authenticated user.
   * Safe to invoke by non-admin users without touching global unranked backfill or other tenants.
   */
  async processUserBatch(userId: string): Promise<number> {
    if (this.queue.isPaused()) {
      this.logger.debug('Ranking worker is paused due to quota exhaustion; skipping user batch.');
      return 0;
    }

    const parentStore = RequestContext.getStore();
    const tasks = await this.queue.dequeue(this.batchSize, userId);
    return this.processTasks(
      tasks,
      parentStore?.source === 'http' ? { inheritHttpContext: parentStore } : undefined,
    );
  }

  private async evaluateUnrankedJob(
    job: JobRecord,
    prefs: SearchPreferences<Date>,
    targetUserId?: string,
  ): Promise<void> {
    // Stage 1: Hard Filter Veto
    const filterRes = this.hardFilter.evaluate(job, prefs);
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
        targetUserId,
        0.0,
      );
      return;
    }

    // Stage 2: Local Coarse Matcher
    const coarseRes = this.coarseMatcher.score(job, prefs);
    if (coarseRes.isEligibleForLlm) {
      await this.queue.enqueue(job.id, prefs.id, undefined, targetUserId, coarseRes.coarseScore);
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
        targetUserId,
        coarseRes.coarseScore,
      );
    }
  }

  private async processTasks(
    tasks: RankingTask[],
    options?: { inheritHttpContext?: RequestStore },
  ): Promise<number> {
    if (tasks.length === 0) {
      return 0;
    }

    let processedCount = 0;
    this.logger.log(`Processing batch of ${tasks.length} ranking task(s)...`);

    const isHttpTriggered = options?.inheritHttpContext?.source === 'http';
    const serverProvider = this.configService.get('RANKING_PROVIDER', { infer: true });

    // Stage 3 Deep AI ranking with candidate CV context
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      const traceId = task.traceId || RequestContext.generateTraceId('rank');
      let quotaError: LlmQuotaExceededError | null = null;
      let fatalByokError: unknown = null;

      await RequestContext.run(
        {
          traceId,
          source: isHttpTriggered ? 'http' : 'worker',
          userId: task.userId,
          backgroundDomain: isHttpTriggered ? undefined : 'ranking',
          byokCredentials: options?.inheritHttpContext?.byokCredentials,
        },
        async () => {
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

            const targetUserId = task.userId || preferences.userId;

            if (
              !isHttpTriggered &&
              targetUserId &&
              this.backgroundQuota &&
              serverProvider !== 'baseline' &&
              !isBoardSource(job.sourceId)
            ) {
              const allowed = await this.backgroundQuota.tryConsumeRankingCall(targetUserId);
              if (!allowed) {
                await this.queue.defer(
                  task,
                  getNextUtcMidnight(),
                  'Daily background ranking quota reached (50 calls or 5 high-match jobs)',
                );
                return;
              }
            }

            // Load candidate profile CV & experience context if userId is present
            const candidateContext = targetUserId
              ? await this.loadCandidateContext(targetUserId)
              : undefined;

            const effectiveDescription = await resolveTranslatedDescription(
              this.prisma,
              job.id,
              job.description,
            );
            const jobForRanking: NormalizedJob =
              effectiveDescription !== job.description
                ? { ...job, description: effectiveDescription }
                : job;

            const rankingResult = await this.rankingService.rankJob(
              jobForRanking,
              preferences,
              candidateContext,
            );
            await this.jobRepository.saveScore(
              task.jobId,
              rankingResult,
              targetUserId ?? undefined,
              task.coarseScore,
            );
            if (!isHttpTriggered) {
              await this.embedJobIfChanged(jobForRanking, job.id);
            }
            if (
              !isHttpTriggered &&
              targetUserId &&
              this.backgroundQuota &&
              serverProvider !== 'baseline' &&
              !isBoardSource(job.sourceId)
            ) {
              await this.backgroundQuota.recordRankingHighMatch(targetUserId, rankingResult.score);
            }
            await this.queue.complete(task);

            processedCount++;
            this.logger.log(
              `Ranked job "${job.title}" (${job.company}) -> score: ${rankingResult.score.toFixed(2)} [${rankingResult.rankingVersion}]`,
            );
          } catch (err: unknown) {
            if (err instanceof ByokKeyRequiredException || err instanceof ByokKeyInvalidException) {
              fatalByokError = err;
              return;
            }
            if (err instanceof LlmQuotaExceededError) {
              quotaError = err;
              this.logger.warn(
                `Quota exceeded during ranking for job "${task.jobId}" (${err.provider}/${err.model}). Reset at: ${err.resetAt.toISOString()}`,
              );
              await this.queue.defer(task, err.resetAt, `Quota exceeded: ${err.message}`);
              return;
            }

            const error = err instanceof Error ? err : new Error(String(err));
            this.logger.warn(`Error ranking job "${task.jobId}": ${error.message}`);
            await this.queue.retry(task, error);
          }
        },
      );

      if (fatalByokError) {
        throw fatalByokError;
      }

      if (quotaError) {
        const qErr: LlmQuotaExceededError = quotaError;
        for (let j = i + 1; j < tasks.length; j++) {
          await this.queue.defer(
            tasks[j],
            qErr.resetAt,
            `Quota exceeded by batch predecessor (${qErr.provider}/${qErr.model})`,
          );
        }
        this.queue.pauseUntil(qErr.resetAt, `Quota exceeded for ${qErr.provider}/${qErr.model}`);
        break;
      }
    }

    return processedCount;
  }

  /**
   * Re-evaluates a single persisted job for the user: repairs stale HTML/metadata
   * in storage if needed, re-runs fit ranking against latest profile/preferences,
   * and persists a refreshed JobScore.
   */
  async rerankJob(jobId: string, userId: string, options?: { force?: boolean }): Promise<boolean> {
    const job = await this.jobRepository.findById(jobId, userId);
    if (!job) {
      return false;
    }

    const cleanDescription = stripHtml(job.description);
    const repairedWorkMode =
      job.workMode ?? inferWorkMode(job.title, job.location, undefined, cleanDescription);
    const repairedSeniority = job.seniority ?? inferSeniority(job.title, cleanDescription);
    const repairedSalary = job.rawSalary ?? extractSalaryFromText(cleanDescription);

    if (
      job.ownerUserId === userId &&
      (cleanDescription !== (job.description ?? '') ||
        repairedWorkMode !== (job.workMode ?? null) ||
        repairedSeniority !== (job.seniority ?? null) ||
        repairedSalary !== (job.rawSalary ?? null)) &&
      typeof this.prisma.job?.update === 'function'
    ) {
      await this.prisma.job.update({
        where: { id: job.id },
        data: {
          description: cleanDescription || null,
          workMode: repairedWorkMode,
          seniority: repairedSeniority,
          rawSalary: repairedSalary,
        },
      });
    }

    const preferences = this.preferencesRepository.findOrCreateForUser
      ? await this.preferencesRepository.findOrCreateForUser(userId)
      : await this.preferencesRepository.findOrCreateDefault();
    const candidateContext = await this.loadCandidateContext(userId);
    const translatedDescription = await resolveTranslatedDescription(
      this.prisma,
      job.id,
      cleanDescription,
    );

    const normalizedJob: NormalizedJob = {
      sourceId: job.sourceId,
      sourceJobId: job.sourceJobId,
      canonicalUrl: job.canonicalUrl,
      applyUrl: job.applyUrl ?? undefined,
      company: job.company,
      title: job.title,
      description: translatedDescription ?? cleanDescription,
      location: job.location ?? null,
      workMode: repairedWorkMode ?? null,
      employmentType: job.employmentType ?? null,
      seniority: repairedSeniority ?? null,
      rawSalary: repairedSalary ?? undefined,
      postedAt: job.postedAt ?? null,
    };

    const allowBoardAi = RequestContext.getSource() === 'http';

    if (!options?.force && typeof this.prisma.jobScore?.findFirst === 'function') {
      const inputHash = computeRankingInputHash(normalizedJob, preferences, candidateContext);
      const existing = await this.prisma.jobScore.findFirst({
        where: {
          jobId: job.id,
          userId,
          inputHash,
          NOT: [
            { rankingVersion: { contains: 'fallback' } },
            { explanation: { startsWith: '[Fallback:' } },
            ...(allowBoardAi && isBoardSource(job.sourceId)
              ? [{ rankingVersion: { startsWith: 'baseline-' } }]
              : []),
          ],
        },
        orderBy: { scoredAt: 'desc' },
      });
      if (existing) {
        this.logger.debug(`Skipping redundant rerank for job "${job.id}" (inputHash unchanged).`);
        return true;
      }
    }

    const rankingResult = allowBoardAi
      ? await this.rankingService.rankJob(normalizedJob, preferences, candidateContext, {
          allowBoardAi: true,
        })
      : await this.rankingService.rankJob(normalizedJob, preferences, candidateContext);
    await this.jobRepository.saveScore(job.id, rankingResult, userId);
    return true;
  }

  private async embedJobIfChanged(
    job: Pick<NormalizedJob, 'title' | 'company' | 'description'>,
    jobId: string,
  ): Promise<void> {
    if (!this.embeddingService || !this.hybridSearch) return;
    const text = `${job.title}\n${job.company}\n${job.description ?? ''}`.trim();
    if (!text) return;
    const hash = EmbeddingService.hashText(text);
    const existingHash = await this.hybridSearch.getJobEmbeddingHash(jobId).catch(() => null);
    if (existingHash === hash) return;
    const embedded = await this.embeddingService.embedText(text);
    if (!embedded) return;
    await this.hybridSearch
      .storeJobEmbedding(jobId, embedded.values, embedded.model, hash)
      .catch((err) =>
        this.logger.warn(
          `Failed to persist embedding for job ${jobId}: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
  }

  /**
   * Generates and persists the detailed Fit & Strategy reportData lazily on demand
   * for an already-scored job so background/low-match rankings skip report token spend.
   */
  async generateJobReport(jobId: string, userId: string): Promise<boolean> {
    const job = await this.jobRepository.findById(jobId, userId);
    if (!job) {
      return false;
    }
    if (!this.modelRanker) {
      throw new Error('ModelRanker is not configured for on-demand report generation.');
    }

    const latestScore = await this.prisma.jobScore.findFirst({
      where: {
        jobId: job.id,
        userId,
        NOT: [
          { rankingVersion: { contains: 'fallback' } },
          { explanation: { startsWith: '[Fallback:' } },
        ],
      },
      orderBy: { scoredAt: 'desc' },
    });

    if (!latestScore) {
      throw new Error('Evaluate this job first before generating a fit report.');
    }

    if (latestScore.reportData) {
      return true;
    }

    const preferences = this.preferencesRepository.findOrCreateForUser
      ? await this.preferencesRepository.findOrCreateForUser(userId)
      : await this.preferencesRepository.findOrCreateDefault();
    const candidateContext = await this.loadCandidateContext(userId);
    const cleanDescription = stripHtml(job.description);
    const translatedDescription = await resolveTranslatedDescription(
      this.prisma,
      job.id,
      cleanDescription,
    );

    const normalizedJob: NormalizedJob = {
      sourceId: job.sourceId,
      sourceJobId: job.sourceJobId,
      canonicalUrl: job.canonicalUrl,
      applyUrl: job.applyUrl ?? undefined,
      company: job.company,
      title: job.title,
      description: translatedDescription ?? cleanDescription,
      location: job.location ?? null,
      workMode: job.workMode ?? null,
      employmentType: job.employmentType ?? null,
      seniority: job.seniority ?? null,
      rawSalary: job.rawSalary ?? undefined,
      postedAt: job.postedAt ?? null,
    };

    const reportData = await this.modelRanker.generateReport(
      normalizedJob,
      preferences,
      {
        score: latestScore.score,
        verdict: latestScore.verdict,
        explanation: latestScore.explanation,
        matchedSkills: JSON.parse(latestScore.matchedSkills || '[]'),
        missingSkills: JSON.parse(latestScore.missingSkills || '[]'),
      },
      candidateContext,
    );

    await this.prisma.jobScore.update({
      where: { id: latestScore.id },
      data: { reportData: JSON.stringify(reportData) },
    });
    return true;
  }

  private async loadCandidateContext(userId: string): Promise<CandidateRankingContext | undefined> {
    if (typeof this.prisma.userProfile?.findUnique !== 'function') {
      return undefined;
    }

    const profile = await this.prisma.userProfile.findUnique({
      where: { id: userId },
      include: {
        user: {
          select: {
            documents: { where: { type: 'cv', isPrimary: true }, take: 1 },
            experiences: {
              take: 10,
              orderBy: { displayOrder: 'asc' },
              select: {
                type: true,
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

    if (!profile) {
      return undefined;
    }

    const totalExperienceYears = computeMergedExperienceYears(profile.user?.experiences ?? []);

    return {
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
      totalExperienceYears,
      skillsWithYears: JSON.parse(profile.skills || '[]'),
    };
  }
}
