import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { RankingWorkerService } from './ranking-worker.service';
import { RankingQueue, RankingTask } from './ranking-queue.interface';
import { JobRepository } from '../../jobs/jobs.repository';
import { PreferencesRepository } from '../../preferences/preferences.repository';
import { RankingService } from '../ranking.service';
import { JobRecord, SearchPreferences } from '@next-opportunity/shared-types';

import { HardFilterService } from '../funnel/hard-filter.service';
import { LocalCoarseMatcher } from '../funnel/local-coarse-matcher.service';
import { PrismaService } from '../../storage/prisma.service';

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
      getStatus: jest.fn().mockResolvedValue({ pending: 0, inFlight: 0, deadLetter: 0 }),
    };

    mockJobRepository = {
      findUnranked: jest.fn().mockResolvedValue([]),
      findById: jest.fn().mockResolvedValue(mockJobRecord),
      saveScore: jest.fn().mockResolvedValue(undefined),
      findRanked: jest.fn().mockResolvedValue([]),
      upsertJob: jest.fn(),
      findAll: jest.fn(),
      count: jest.fn(),
    };

    mockPreferencesRepository = {
      findOrCreateDefault: jest.fn().mockResolvedValue(mockPrefs),
      findById: jest.fn().mockResolvedValue(mockPrefs),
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
});
