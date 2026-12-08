import { PrismaJobRepository } from './prisma-jobs.repository';

describe('PrismaJobRepository tenant isolation', () => {
  const prismaMock = {
    job: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    jobScore: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    jobApplication: {
      findUnique: jest.fn(),
    },
    userDocument: {
      findMany: jest.fn(),
    },
  };

  let repo: PrismaJobRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    repo = new PrismaJobRepository(prismaMock as any);
  });

  it('findAll filters by ownerUserId OR null when userId is provided', async () => {
    prismaMock.job.findMany.mockResolvedValue([]);

    await repo.findAll({ userId: 'user-1', limit: 20, offset: 0 });

    expect(prismaMock.job.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ ownerUserId: 'user-1' }, { ownerUserId: null }],
        }),
      }),
    );
  });

  it('findById enforces ownerUserId or null when userId is provided', async () => {
    prismaMock.job.findFirst.mockResolvedValue(null);

    const res = await repo.findById('job-other', 'user-1');

    expect(res).toBeNull();
    expect(prismaMock.job.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'job-other',
        OR: [{ ownerUserId: 'user-1' }, { ownerUserId: null }],
      },
    });
  });

  it('findDetailById returns hydrated job, ranking, application, and workspace for accessible job', async () => {
    prismaMock.job.findFirst.mockResolvedValue({
      id: 'job-1',
      sourceId: 'remotive',
      sourceJobId: 'ext-1',
      ownerUserId: null,
      deduplicationKey: 'k1',
      canonicalUrl: 'https://acme.com/jobs/1',
      applyUrl: 'https://acme.com/jobs/1/apply',
      rawSalary: '$180k',
      company: 'Acme',
      title: 'Staff Engineer',
      description: 'Build reliable APIs',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'senior',
      postedAt: null,
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.jobScore.findFirst.mockResolvedValue({
      id: 'score-1',
      jobId: 'job-1',
      userId: 'user-1',
      score: 0.9,
      coarseScore: 0.85,
      verdict: 'PRIORITIZE',
      explanation: 'Strong TypeScript match',
      matchedSkills: '["TypeScript"]',
      missingSkills: '[]',
      suggestedFilename: null,
      reportMarkdown: '# Strategy',
      reportStorageProvider: null,
      reportStorageKey: null,
      reportWebViewUrl: null,
      breakdown: null,
      rankingVersion: 'v1',
      scoredAt: new Date(),
    });
    prismaMock.jobApplication.findUnique.mockResolvedValue({
      id: 'app-1',
      userId: 'user-1',
      jobId: 'job-1',
      status: 'VIEWED',
      appliedAt: null,
      notes: 'Checking team details',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.userDocument.findMany.mockResolvedValue([]);

    const detail = await repo.findDetailById('job-1', 'user-1');

    expect(detail).not.toBeNull();
    expect(detail?.job.id).toBe('job-1');
    expect(detail?.ranking?.score).toBe(0.9);
    expect(detail?.application?.status).toBe('VIEWED');
    expect(detail?.workspace).toBeNull();
  });

  it('findScoredJobIdsForUser queries JobScore strictly for the given userId and jobIds', async () => {
    prismaMock.jobScore.findMany.mockResolvedValue([{ jobId: 'job-2' }]);

    const scored = await repo.findScoredJobIdsForUser(['job-1', 'job-2'], 'user-2');

    expect(prismaMock.jobScore.findMany).toHaveBeenCalledWith({
      where: {
        jobId: { in: ['job-1', 'job-2'] },
        userId: 'user-2',
      },
      select: { jobId: true },
    });
    expect(scored).toEqual(new Set(['job-2']));
  });

  it('findRanked and findDetailById never fall back to shared userId: null scores when userId is specified', async () => {
    prismaMock.jobScore.findMany.mockResolvedValueOnce([]);
    await repo.findRanked({ userId: 'user-1', limit: 20, offset: 0 });

    expect(prismaMock.jobScore.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
        }),
      }),
    );

    prismaMock.job.findFirst.mockResolvedValueOnce({
      id: 'job-shared',
      sourceId: 'remotive',
      sourceJobId: 'ext-shared',
      ownerUserId: null,
      deduplicationKey: 'k-shared',
      canonicalUrl: 'https://acme.com/jobs/shared',
      applyUrl: null,
      rawSalary: null,
      company: 'Acme',
      title: 'Shared Role',
      description: 'Desc',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'senior',
      postedAt: null,
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.jobScore.findFirst.mockResolvedValueOnce(null);
    prismaMock.jobApplication.findUnique.mockResolvedValueOnce(null);
    prismaMock.userDocument.findMany.mockResolvedValueOnce([]);

    const detail = await repo.findDetailById('job-shared', 'user-1');
    expect(detail?.ranking).toBeNull();
    expect(prismaMock.jobScore.findFirst).toHaveBeenCalledTimes(1);
    expect(prismaMock.jobScore.findFirst).toHaveBeenCalledWith({
      where: { jobId: 'job-shared', userId: 'user-1' },
      orderBy: { scoredAt: 'desc' },
    });
  });
});
