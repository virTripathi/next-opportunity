import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { RankingWorkerService } from './ranking-worker.service';
import { RankingQueue, RankingTask } from './ranking-queue.interface';
import { JobRepository } from '../../jobs/jobs.repository';
import { PreferencesRepository } from '../../preferences/preferences.repository';
import { RankingService } from '../ranking.service';
import { JobRecord, SearchPreferences } from '@runglane/shared-types';

import { HardFilterService } from '../funnel/hard-filter.service';
import { LocalCoarseMatcher } from '../funnel/local-coarse-matcher.service';
import { PrismaService } from '../../storage/prisma.service';
import { LlmQuotaExceededError } from '../harness/llm-quota-exceeded.error';
import { RequestContext } from '../../common/context/request-context';
import { BackgroundQuotaService } from '../../common/quota/background-quota.service';

describe('RankingWorkerService', () => {
  let worker: RankingWorkerService;
  let mockQueue: jest.Mocked<RankingQueue>;
  let mockJobRepository: jest.Mocked<JobRepository>;
  let mockPreferencesRepository: jest.Mocked<PreferencesRepository>;
  let mockRankingService: jest.Mocked<RankingService>;
  let mockPrismaService: any;
  let mockConfig: Record<string, unknown>;

  const mockJobRecord: JobRecord = {
    id: 'job-1',
    sourceId: 'arbeitnow',
    sourceJobId: '101',
    deduplicationKey: 'arbeitnow::id::101',
    canonicalUrl: 'https://example.com/101',
    company: 'Acme Inc',
    title: 'Senior TypeScript Dev',
    description: 'Looking for NestJS and SQLite.',
    location: 'Remote',
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date(),
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPrefs: SearchPreferences<Date> = {
    id: 'pref-default',
    name: 'default',
    targetTitles: ['TypeScript Dev'],
    skills: ['TypeScript', 'NestJS'],
    locations: ['Remote'],
    workModes: ['remote'],
    seniority: ['senior'],
    excludedCompanies: [],
    excludedKeywords: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    mockConfig = {
      RANKING_WORKER_ENABLED: false, // Don't start timers automatically in test
      RANKING_WORKER_INTERVAL_MS: 60000,
      RANKING_WORKER_BATCH_SIZE: 5,
      RANKING_WEIGHT_SKILLS: 0.45,
      RANKING_WEIGHT_TITLE: 0.3,
      RANKING_WEIGHT_SENIORITY: 0.15,
      RANKING_WEIGHT_WORK_MODE: 0.1,
      RANKING_COARSE_THRESHOLD: 0.35,
      RANKING_MAX_LLM_CANDIDATES: 15,
    };

    mockQueue = {
      isQueued: jest.fn().mockReturnValue(false),
      enqueue: jest.fn().mockResolvedValue(undefined),
      enqueueBatch: jest.fn().mockResolvedValue(undefined),
      dequeue: jest.fn().mockResolvedValue([]),
      retry: jest.fn().mockResolvedValue(undefined),
      complete: jest.fn().mockResolvedValue(undefined),
      defer: jest.fn().mockResolvedValue(undefined),
      pauseUntil: jest.fn(),
      isPaused: jest.fn().mockReturnValue(false),
      getPausedUntil: jest.fn().mockReturnValue(null),
      getStatus: jest.fn().mockResolvedValue({ pending: 0, inFlight: 0, deadLetter: 0 }),
    };

    mockJobRepository = {
      findUnranked: jest.fn().mockResolvedValue([]),
      findById: jest.fn().mockResolvedValue(mockJobRecord),
      findDetailById: jest.fn().mockResolvedValue(null),
      saveScore: jest.fn().mockResolvedValue(undefined),
      findRanked: jest.fn().mockResolvedValue([]),
      getRankedFacets: jest.fn(),
      upsertJob: jest.fn(),
      findAll: jest.fn(),
      count: jest.fn(),
    };

    mockPreferencesRepository = {
      findOrCreateDefault: jest.fn().mockResolvedValue(mockPrefs),
      findById: jest.fn().mockResolvedValue(mockPrefs),
      findByUserId: jest.fn().mockResolvedValue(null),
      findDefault: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    };

    mockRankingService = {
      rankJob: jest.fn().mockResolvedValue({
        score: 0.85,
        explanation: 'Great match',
        matchedSkills: ['TypeScript', 'NestJS'],
        missingSkills: [],
        rankingVersion: 'baseline-1.0',
      }),
    } as unknown as jest.Mocked<RankingService>;

    mockPrismaService = {
      userProfile: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankingWorkerService,
        HardFilterService,
        LocalCoarseMatcher,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => mockConfig[key]),
          },
        },
        { provide: RankingQueue, useValue: mockQueue },
        { provide: JobRepository, useValue: mockJobRepository },
        { provide: PreferencesRepository, useValue: mockPreferencesRepository },
        { provide: RankingService, useValue: mockRankingService },
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile();

    worker = module.get<RankingWorkerService>(RankingWorkerService);
  });

  it('should discover unranked jobs from DB, filter through funnel, and process dequeued tasks', async () => {
    mockJobRepository.findUnranked.mockResolvedValueOnce([mockJobRecord]);

    const task: RankingTask = {
      id: 'task-1',
      jobId: 'job-1',
      attempt: 0,
      maxRetries: 3,
      createdAt: new Date(),
      nextRunAt: new Date(),
    };
    mockQueue.dequeue.mockResolvedValueOnce([task]);

    const count = await worker.processNextBatch();

    expect(count).toBe(1);
    expect(mockQueue.enqueue).toHaveBeenCalledWith(
      'job-1',
      'pref-default',
      undefined,
      undefined,
      expect.any(Number),
    );
    expect(mockRankingService.rankJob).toHaveBeenCalledWith(mockJobRecord, mockPrefs, undefined);
    expect(mockJobRepository.saveScore).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ score: 0.85 }),
      undefined,
      undefined,
    );
    expect(mockQueue.complete).toHaveBeenCalledWith(task);
  });

  it('should handle ranking failure by scheduling task retry', async () => {
    const task: RankingTask = {
      id: 'task-err',
      jobId: 'job-1',
      attempt: 0,
      maxRetries: 3,
      createdAt: new Date(),
      nextRunAt: new Date(),
    };
    mockQueue.dequeue.mockResolvedValueOnce([task]);
    mockRankingService.rankJob.mockRejectedValueOnce(new Error('Rate limit'));

    const count = await worker.processNextBatch();

    expect(count).toBe(0);
    expect(mockQueue.retry).toHaveBeenCalledWith(task, expect.any(Error));
    expect(mockJobRepository.saveScore).not.toHaveBeenCalled();
    expect(mockQueue.complete).not.toHaveBeenCalled();
  });

  it('should prevent concurrent execution if a batch is already in progress', async () => {
    (worker as unknown as { isProcessing: boolean }).isProcessing = true;

    const count = await worker.processNextBatch();

    expect(count).toBe(0);
    expect(mockQueue.dequeue).not.toHaveBeenCalled();
  });

  it('should defer task and pause queue when LlmQuotaExceededError is thrown', async () => {
    const task1: RankingTask = {
      id: 'task-1',
      jobId: 'job-1',
      attempt: 0,
      maxRetries: 3,
      createdAt: new Date(),
      nextRunAt: new Date(),
    };
    const task2: RankingTask = {
      id: 'task-2',
      jobId: 'job-2',
      attempt: 0,
      maxRetries: 3,
      createdAt: new Date(),
      nextRunAt: new Date(),
    };

    mockQueue.dequeue.mockResolvedValueOnce([task1, task2]);
    const resetAt = new Date(Date.now() + 54000000); // 15 hours
    const quotaError = new LlmQuotaExceededError(
      'Daily limit exceeded',
      'gemini',
      'gemini-3.5-flash-lite',
      resetAt,
      54000000,
    );
    mockRankingService.rankJob.mockRejectedValueOnce(quotaError);

    const count = await worker.processNextBatch();

    expect(count).toBe(0);
    // Task 1 should be deferred, NOT retried (no retry count increment)
    expect(mockQueue.retry).not.toHaveBeenCalled();
    expect(mockQueue.defer).toHaveBeenCalledWith(
      task1,
      resetAt,
      expect.stringContaining('Quota exceeded'),
    );
    // Task 2 (remaining in batch) should also be deferred to resetAt
    expect(mockQueue.defer).toHaveBeenCalledWith(
      task2,
      resetAt,
      expect.stringContaining('Quota exceeded by batch predecessor'),
    );
    // Queue should be paused until resetAt
    expect(mockQueue.pauseUntil).toHaveBeenCalledWith(
      resetAt,
      expect.stringContaining('gemini/gemini-3.5-flash-lite'),
    );
  });

  it('should skip batch processing tick if queue is currently paused', async () => {
    mockQueue.isPaused.mockReturnValue(true);

    const count = await worker.processNextBatch();

    expect(count).toBe(0);
    expect(mockJobRepository.findUnranked).not.toHaveBeenCalled();
    expect(mockQueue.dequeue).not.toHaveBeenCalled();
  });

  it('never borrows another user preferences when defaultPrefs has empty skills and targetTitles', async () => {
    const emptyDefaultPrefs: SearchPreferences<Date> = {
      ...mockPrefs,
      id: 'pref-empty',
      userId: null,
      targetTitles: [],
      skills: [],
      workModes: [],
      seniority: [],
    };
    const findLatestConfigured = jest.fn().mockResolvedValue({
      ...mockPrefs,
      id: 'pref-victim',
      userId: 'user-victim',
    });
    mockPreferencesRepository.findOrCreateDefault.mockResolvedValueOnce(emptyDefaultPrefs);
    (mockPreferencesRepository as any).findLatestConfigured = findLatestConfigured;
    mockJobRepository.findUnranked.mockResolvedValueOnce([mockJobRecord]);

    await worker.processNextBatch();

    expect(findLatestConfigured).not.toHaveBeenCalled();
    expect(mockQueue.enqueue).not.toHaveBeenCalled();
    expect(mockJobRepository.saveScore).not.toHaveBeenCalled();
  });

  it('resolves ownerUserId preferences via findByUserId for private unranked jobs and skips when unconfigured', async () => {
    const privateJobUser2: JobRecord = {
      ...mockJobRecord,
      id: 'job-private-2',
      ownerUserId: 'user-2',
    };
    const privateJobNoPrefs: JobRecord = {
      ...mockJobRecord,
      id: 'job-private-3',
      ownerUserId: 'user-3',
    };
    const prefsUser2: SearchPreferences<Date> = {
      ...mockPrefs,
      id: 'pref-user-2',
      userId: 'user-2',
    };
    (mockPreferencesRepository.findByUserId as jest.Mock).mockImplementation(async (uid: string) =>
      uid === 'user-2' ? prefsUser2 : null,
    );
    mockJobRepository.findUnranked.mockResolvedValueOnce([privateJobUser2, privateJobNoPrefs]);

    await worker.processNextBatch();

    expect(mockPreferencesRepository.findByUserId).toHaveBeenCalledWith('user-2');
    expect(mockPreferencesRepository.findByUserId).toHaveBeenCalledWith('user-3');
    expect(mockQueue.enqueue).toHaveBeenCalledTimes(1);
    expect(mockQueue.enqueue).toHaveBeenCalledWith(
      'job-private-2',
      'pref-user-2',
      undefined,
      'user-2',
      expect.any(Number),
    );
  });

  it('processUserBatch dequeues and scores only tasks for the requested userId', async () => {
    const prefsUser2: SearchPreferences<Date> = {
      ...mockPrefs,
      id: 'pref-user-2',
      userId: 'user-2',
    };
    const user2Task: RankingTask = {
      id: 'task-u2',
      jobId: 'job-1',
      userId: 'user-2',
      preferencesId: 'pref-user-2',
      attempt: 0,
      maxRetries: 3,
      createdAt: new Date(),
      nextRunAt: new Date(),
    };
    mockPreferencesRepository.findById.mockResolvedValueOnce(prefsUser2);
    mockQueue.dequeue.mockResolvedValueOnce([user2Task]);

    const processed = await worker.processUserBatch('user-2');

    expect(processed).toBe(1);
    expect(mockJobRepository.findUnranked).not.toHaveBeenCalled();
    expect(mockQueue.dequeue).toHaveBeenCalledWith(5, 'user-2');
    expect(mockJobRepository.saveScore).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({ score: 0.85 }),
      'user-2',
      undefined,
    );
    expect(mockQueue.complete).toHaveBeenCalledWith(user2Task);
  });

  it('rerankJob repairs dirty HTML/metadata, re-ranks for user, and saves updated score', async () => {
    const dirtyJob: JobRecord = {
      ...mockJobRecord,
      id: 'job-dirty',
      ownerUserId: 'user-1',
      location: 'London',
      description: '&lt;p&gt;Python developer in London. Hybrid working.&lt;/p&gt;',
      workMode: null,
      rawSalary: null,
    };
    mockJobRepository.findById.mockResolvedValueOnce(dirtyJob);
    mockPrismaService.job = { update: jest.fn().mockResolvedValue(dirtyJob) };

    const result = await worker.rerankJob('job-dirty', 'user-1');

    expect(result).toBe(true);
    expect(mockJobRepository.findById).toHaveBeenCalledWith('job-dirty', 'user-1');
    expect(mockPrismaService.job.update).toHaveBeenCalledWith({
      where: { id: 'job-dirty' },
      data: expect.objectContaining({
        description: expect.stringContaining('Python developer in London.'),
        workMode: 'hybrid',
      }),
    });
    expect(mockRankingService.rankJob).toHaveBeenCalled();
    expect(mockJobRepository.saveScore).toHaveBeenCalledWith(
      'job-dirty',
      expect.objectContaining({ score: 0.85 }),
      'user-1',
    );
  });

  it('rerankJob does NOT mutate shared catalog Job row when ownerUserId is null', async () => {
    const sharedDirtyJob: JobRecord = {
      ...mockJobRecord,
      id: 'job-shared-dirty',
      ownerUserId: null,
      description: '&lt;p&gt;TypeScript engineer&lt;/p&gt;',
      workMode: null,
      rawSalary: null,
    };
    mockJobRepository.findById.mockResolvedValueOnce(sharedDirtyJob);
    mockPrismaService.job = { update: jest.fn() };

    const result = await worker.rerankJob('job-shared-dirty', 'user-1');

    expect(result).toBe(true);
    expect(mockPrismaService.job.update).not.toHaveBeenCalled();
    expect(mockRankingService.rankJob).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'TypeScript engineer' }),
      expect.anything(),
      undefined,
    );
  });

  it('rerankJob returns false when job is missing or inaccessible', async () => {
    mockJobRepository.findById.mockResolvedValueOnce(null);

    const result = await worker.rerankJob('missing-job', 'user-1');

    expect(result).toBe(false);
    expect(mockRankingService.rankJob).not.toHaveBeenCalled();
  });

  it('loadCandidateContext filters primary documents strictly by type: cv', async () => {
    mockJobRepository.findById.mockResolvedValueOnce({ ...mockJobRecord, ownerUserId: 'user-1' });
    mockPrismaService.userProfile = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'user-1',
        name: 'Virat',
        user: { documents: [], experiences: [] },
      }),
    };
    mockPrismaService.job = { update: jest.fn() };

    await worker.rerankJob('job-1', 'user-1');

    expect(mockPrismaService.userProfile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          user: {
            select: expect.objectContaining({
              documents: expect.objectContaining({
                where: expect.objectContaining({ type: 'cv' }),
              }),
            }),
          },
        },
      }),
    );
  });

  it('scans unranked shared jobs per user when findAllUserPreferences is available', async () => {
    const prefsA = { ...mockPrefs, id: 'pref-a', userId: 'user-a' };
    const prefsB = { ...mockPrefs, id: 'pref-b', userId: 'user-b' };
    (mockPreferencesRepository as any).findAllUserPreferences = jest
      .fn()
      .mockResolvedValue([prefsA, prefsB]);
    const sharedJob: JobRecord = { ...mockJobRecord, id: 'job-shared', ownerUserId: null };
    mockJobRepository.findUnranked.mockResolvedValueOnce([]).mockResolvedValueOnce([sharedJob]);

    await worker.processNextBatch();

    expect(mockJobRepository.findUnranked).toHaveBeenCalledWith(15, 'user-a');
    expect(mockJobRepository.findUnranked).toHaveBeenCalledWith(15, 'user-b');
    expect(mockQueue.enqueue).toHaveBeenCalledWith(
      'job-shared',
      'pref-b',
      undefined,
      'user-b',
      expect.any(Number),
    );
  });

  it('defers background ranking tasks when user daily cap is reached and records >= 0.80 high matches', async () => {
    const mockQuota = {
      tryConsumeRankingCall: jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false),
      recordRankingHighMatch: jest.fn().mockResolvedValue(undefined),
    } as unknown as BackgroundQuotaService;

    const fakeConfig = {
      get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'gemini' : mockConfig[key])),
    } as unknown as ConfigService<any, true>;

    const workerWithQuota = new RankingWorkerService(
      fakeConfig,
      mockQueue,
      mockJobRepository,
      mockPreferencesRepository,
      mockRankingService,
      new HardFilterService(),
      new LocalCoarseMatcher(fakeConfig),
      mockPrismaService,
      mockQuota,
    );

    const task1: RankingTask = {
      id: 't1',
      jobId: 'job-1',
      preferencesId: 'pref-default',
      userId: 'user-1',
      attempt: 0,
      maxRetries: 3,
      createdAt: new Date(),
      nextRunAt: new Date(),
    };
    const task2: RankingTask = { ...task1, id: 't2', jobId: 'job-2' };

    mockQueue.dequeue.mockResolvedValueOnce([task1, task2]);
    mockJobRepository.findById.mockResolvedValue(mockJobRecord);
    mockRankingService.rankJob.mockResolvedValueOnce({
      score: 0.84,
      explanation: 'Strong match',
      matchedSkills: ['TypeScript'],
      missingSkills: [],
      rankingVersion: 'gemini-test',
    });

    const processed = await workerWithQuota.processNextBatch();

    expect(processed).toBe(1);
    expect(mockQuota.tryConsumeRankingCall).toHaveBeenCalledTimes(2);
    expect(mockQuota.recordRankingHighMatch).toHaveBeenCalledWith('user-1', 0.84);
    expect(mockQueue.defer).toHaveBeenCalledWith(
      task2,
      expect.any(Date),
      expect.stringContaining('Daily background ranking quota reached'),
    );
  });

  it('preserves HTTP BYOK context inside processUserBatch without consuming background quota', async () => {
    const mockQuota = {
      tryConsumeRankingCall: jest.fn(),
      recordRankingHighMatch: jest.fn(),
    } as unknown as BackgroundQuotaService;

    const fakeConfig = {
      get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'gemini' : mockConfig[key])),
    } as unknown as ConfigService<any, true>;

    const workerWithQuota = new RankingWorkerService(
      fakeConfig,
      mockQueue,
      mockJobRepository,
      mockPreferencesRepository,
      mockRankingService,
      new HardFilterService(),
      new LocalCoarseMatcher(fakeConfig),
      mockPrismaService,
      mockQuota,
    );

    const task: RankingTask = {
      id: 't-http',
      jobId: 'job-1',
      preferencesId: 'pref-default',
      userId: 'user-1',
      attempt: 0,
      maxRetries: 3,
      createdAt: new Date(),
      nextRunAt: new Date(),
    };
    mockQueue.dequeue.mockResolvedValueOnce([task]);
    mockJobRepository.findById.mockResolvedValue(mockJobRecord);

    let observedCreds: unknown;
    let observedSource: unknown;
    mockRankingService.rankJob.mockImplementationOnce(async () => {
      observedCreds = RequestContext.getByokCredentials();
      observedSource = RequestContext.getSource();
      return {
        score: 0.9,
        explanation: 'BYOK ok',
        matchedSkills: [],
        missingSkills: [],
        rankingVersion: 'openai-gpt-4o-mini',
      };
    });

    await RequestContext.run(
      {
        traceId: 'req-batch',
        source: 'http',
        byokCredentials: { provider: 'openai', apiKey: 'sk-user-123456' },
      },
      () => workerWithQuota.processUserBatch('user-1'),
    );

    expect(observedSource).toBe('http');
    expect(observedCreds).toEqual({ provider: 'openai', apiKey: 'sk-user-123456' });
    expect(mockQuota.tryConsumeRankingCall).not.toHaveBeenCalled();
  });
});
