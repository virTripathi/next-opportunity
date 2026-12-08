import { ForbiddenException } from '@nestjs/common';
import { SearchService } from './search.service';
import { HardFilterService } from '../ranking/funnel/hard-filter.service';
import { LocalCoarseMatcher } from '../ranking/funnel/local-coarse-matcher.service';
import { NormalizedJob, SearchPreferences } from '@next-opportunity/shared-types';

describe('SearchService (with Funnel)', () => {
  let searchService: SearchService;
  let mockConfigService: any;
  let mockPrisma: any;
  let mockRegistry: any;
  let mockJobRepo: any;
  let mockPrefsRepo: any;
  let mockQueue: any;
  let hardFilter: HardFilterService;
  let coarseMatcher: LocalCoarseMatcher;

  const mockPreferences: SearchPreferences<Date> = {
    id: 'pref-1',
    name: 'default',
    targetTitles: ['Backend Engineer'],
    skills: ['TypeScript', 'Node.js'],
    locations: ['Remote'],
    workModes: ['remote'],
    seniority: ['senior'],
    excludedCompanies: ['BlockedCorp'],
    excludedKeywords: ['scam'],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const matchingJob: NormalizedJob = {
    sourceId: 'arbeitnow',
    sourceJobId: 'job-101',
    canonicalUrl: 'https://example.com/jobs/101',
    company: 'Stripe',
    title: 'Senior Backend Engineer',
    description: 'We use TypeScript and Node.js.',
    location: 'Remote',
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date(),
  };

  const blockedCompanyJob: NormalizedJob = {
    ...matchingJob,
    sourceJobId: 'job-102',
    company: 'BlockedCorp',
  };

  const irrelevantJob: NormalizedJob = {
    ...matchingJob,
    sourceJobId: 'job-103',
    title: 'Chef',
    description: 'Cook food in a restaurant.',
    seniority: 'senior',
    workMode: 'remote',
  };

  beforeEach(() => {
    mockConfigService = {
      get: jest.fn((key: string) => {
        if (key === 'ENABLED_JOB_SOURCES') return ['arbeitnow'];
        if (key === 'RANKING_WEIGHT_SKILLS') return 0.45;
        if (key === 'RANKING_WEIGHT_TITLE') return 0.3;
        if (key === 'RANKING_WEIGHT_SENIORITY') return 0.15;
        if (key === 'RANKING_WEIGHT_WORK_MODE') return 0.1;
        if (key === 'RANKING_COARSE_THRESHOLD') return 0.35;
        if (key === 'RANKING_MAX_LLM_CANDIDATES') return 15;
        return undefined;
      }),
    };

    mockPrisma = {
      searchRun: {
        create: jest.fn().mockResolvedValue({ id: 'run-1' }),
        update: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      },
      sourceRunResult: {
        create: jest.fn().mockResolvedValue({ id: 'srr-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
    };

    const mockConnector = {
      sourceId: 'arbeitnow',
      fetchJobs: jest.fn().mockResolvedValue([matchingJob, blockedCompanyJob, irrelevantJob]),
    };

    mockRegistry = {
      getEnabled: jest.fn().mockReturnValue([mockConnector]),
    };

    mockJobRepo = {
      upsertJob: jest.fn().mockImplementation((job: NormalizedJob) => {
        return Promise.resolve({
          record: { ...job, id: `db-${job.sourceJobId}` },
          isNew: true,
        });
      }),
      saveScore: jest.fn().mockResolvedValue(undefined),
    };

    mockPrefsRepo = {
      findOrCreateDefault: jest.fn().mockResolvedValue(mockPreferences),
      findById: jest.fn().mockResolvedValue(mockPreferences),
    };

    mockQueue = {
      enqueue: jest.fn().mockResolvedValue(undefined),
    };

    hardFilter = new HardFilterService();
    coarseMatcher = new LocalCoarseMatcher(mockConfigService);

    searchService = new SearchService(
      mockConfigService,
      mockPrisma,
      mockRegistry,
      mockJobRepo,
      mockPrefsRepo,
      mockQueue,
      hardFilter,
      coarseMatcher,
    );
  });

  it('should run search and route jobs through Stage 1 and Stage 2 funnels', async () => {
    const summary = await searchService.runSearch();

    expect(summary.totalDiscovered).toBe(3);
    expect(summary.totalNew).toBe(3);

    // 1. matchingJob should pass Stage 1 & 2 and be enqueued for Stage 3 LLM
    expect(mockQueue.enqueue).toHaveBeenCalledTimes(1);
    expect(mockQueue.enqueue).toHaveBeenCalledWith(
      'db-job-101',
      'pref-1',
      undefined,
      undefined,
      expect.any(Number),
    );

    // 2. blockedCompanyJob should be pruned by Stage 1 HardFilter
    expect(mockJobRepo.saveScore).toHaveBeenCalledWith(
      'db-job-102',
      expect.objectContaining({
        score: 0.0,
        rankingVersion: 'hard-filter-veto',
      }),
      undefined,
      0.0,
    );

    // 3. irrelevantJob should be pruned by Stage 2 LocalCoarseMatcher
    expect(mockJobRepo.saveScore).toHaveBeenCalledWith(
      'db-job-103',
      expect.objectContaining({
        rankingVersion: 'coarse-pruned',
      }),
      undefined,
      expect.any(Number),
    );
  });

  it('should scope preferences to userId when provided without explicit preferencesId', async () => {
    const userPrefs = { ...mockPreferences, id: 'pref-user-2', userId: 'user-2' };
    mockPrefsRepo.findOrCreateForUser = jest.fn().mockResolvedValue(userPrefs);

    await searchService.runSearch(undefined, 'user-2');

    expect(mockPrefsRepo.findOrCreateForUser).toHaveBeenCalledWith('user-2');
    expect(mockPrefsRepo.findOrCreateDefault).not.toHaveBeenCalled();
    expect(mockQueue.enqueue).toHaveBeenCalledWith(
      'db-job-101',
      'pref-user-2',
      undefined,
      'user-2',
      expect.any(Number),
    );
  });

  it('rejects runSearch with ForbiddenException when explicit preferencesId belongs to another user', async () => {
    mockPrefsRepo.findById.mockResolvedValue({
      ...mockPreferences,
      id: 'pref-victim',
      userId: 'victim-user',
    });

    await expect(searchService.runSearch('pref-victim', 'attacker-user')).rejects.toThrow(
      ForbiddenException,
    );

    mockPrefsRepo.findById.mockResolvedValue({
      ...mockPreferences,
      id: 'pref-orphaned',
      userId: undefined,
    });
    await expect(searchService.runSearch('pref-orphaned', 'attacker-user')).rejects.toThrow(
      ForbiddenException,
    );

    mockPrefsRepo.findById.mockResolvedValue(null);
    await expect(searchService.runSearch('pref-missing', 'attacker-user')).rejects.toThrow(
      /not found/i,
    );
  });

  it('scopes getRecentRuns to the authenticated userId when provided', async () => {
    await (searchService as any).getRecentRuns(10, 'user-2');

    expect(mockPrisma.searchRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { preferences: { userId: 'user-2' } },
      }),
    );
  });

  it('scores existing connector jobs (isNew=false) for a second user when that user has no JobScore yet', async () => {
    const userBPrefs = { ...mockPreferences, id: 'pref-user-b', userId: 'user-b' };
    mockPrefsRepo.findOrCreateForUser = jest.fn().mockResolvedValue(userBPrefs);
    // Simulate User A already discovered all 3 jobs previously
    mockJobRepo.upsertJob.mockImplementation((job: NormalizedJob) =>
      Promise.resolve({
        record: { ...job, id: `db-${job.sourceJobId}` },
        isNew: false,
      }),
    );
    // Simulate db-job-101 & db-job-102 NOT scored for user-b, while db-job-103 was already scored for user-b
    mockJobRepo.findScoredJobIdsForUser = jest.fn().mockResolvedValue(new Set(['db-job-103']));

    const summary = await searchService.runSearch(undefined, 'user-b');

    expect(summary.totalDiscovered).toBe(3);
    expect(summary.totalNew).toBe(0);
    expect(summary.totalDuplicate).toBe(3);
    expect(mockJobRepo.findScoredJobIdsForUser).toHaveBeenCalledWith(
      ['db-job-101', 'db-job-102', 'db-job-103'],
      'user-b',
    );
    // matchingJob (db-job-101) gets enqueued for user-b despite isNew=false
    expect(mockQueue.enqueue).toHaveBeenCalledTimes(1);
    expect(mockQueue.enqueue).toHaveBeenCalledWith(
      'db-job-101',
      'pref-user-b',
      undefined,
      'user-b',
      expect.any(Number),
    );
    // blockedCompanyJob (db-job-102) gets veto score saved for user-b, db-job-103 skipped
    expect(mockJobRepo.saveScore).toHaveBeenCalledTimes(1);
    expect(mockJobRepo.saveScore).toHaveBeenCalledWith(
      'db-job-102',
      expect.objectContaining({ rankingVersion: 'hard-filter-veto' }),
      'user-b',
      0.0,
    );
  });
});
