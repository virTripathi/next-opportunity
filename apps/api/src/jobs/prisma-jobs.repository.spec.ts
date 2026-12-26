import { PrismaJobRepository } from './prisma-jobs.repository';
import { hashJobDescription } from './job-translation.service';

describe('PrismaJobRepository tenant isolation', () => {
  const prismaMock = {
    $queryRaw: jest.fn(),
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
    jobNote: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    jobTranslation: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    jobTailoredDocument: {
      findMany: jest.fn().mockResolvedValue([]),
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
      reportData: JSON.stringify({
        headline: 'Strong TypeScript fit',
        blockers: [],
        roleOverview: { summary: 'Backend platform team' },
        dimensions: [],
        strongestMatches: ['TypeScript'],
        gapsAndRisks: [],
        talkingPoints: [],
        nextSteps: [],
      }),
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

    const detail = await repo.findDetailById('job-1', 'user-1');

    expect(detail).not.toBeNull();
    expect(detail?.job.id).toBe('job-1');
    expect(detail?.ranking?.score).toBe(0.9);
    expect(detail?.ranking?.reportData?.headline).toBe('Strong TypeScript fit');
    expect(detail?.application?.status).toBe('VIEWED');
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

  const flattenQueryRawCall = (args: unknown[]) => {
    const texts: string[] = [];
    const values: unknown[] = [];
    const visit = (item: unknown) => {
      if (
        item &&
        typeof item === 'object' &&
        'strings' in item &&
        Array.isArray((item as { strings?: unknown }).strings)
      ) {
        const sqlObj = item as { strings: string[]; values?: unknown[] };
        texts.push(sqlObj.strings.join('?'));
        for (const v of sqlObj.values ?? []) visit(v);
      } else {
        values.push(item);
      }
    };
    const [head, ...rest] = args;
    if (Array.isArray(head)) {
      texts.push(head.join('?'));
    }
    for (const arg of rest) visit(arg);
    return { text: texts.join(' '), values };
  };

  it('findRanked and findDetailById never fall back to shared userId: null scores when userId is specified', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ total: 0, ids: [] }]);
    const page = await repo.findRanked({ userId: 'user-1', limit: 20, offset: 0 });

    expect(page).toEqual({
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
      hasMore: false,
    });
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    const { text: queryText, values: queryValues } = flattenQueryRawCall(
      prismaMock.$queryRaw.mock.calls[0],
    );
    expect(queryText).toContain('DISTINCT ON (js."jobId")');
    expect(queryText).toContain('"score" DESC, "postedAt" DESC NULLS LAST, "scoredAt" DESC');
    expect(queryText).toContain('js."userId" = ?');
    expect(queryValues).toEqual(['user-1', 'user-1', 20, 0]);
    expect(prismaMock.jobScore.findMany).not.toHaveBeenCalled();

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

  it('findRanked preserves SQL tie-break order (score, postedAt nulls last, scoredAt) and returns accurate total/hasMore', async () => {
    const baseJob = {
      id: 'job-1',
      sourceId: 'remotive',
      sourceJobId: 'ext-1',
      ownerUserId: null,
      deduplicationKey: 'k1',
      canonicalUrl: 'https://acme.com/jobs/1',
      applyUrl: null,
      rawSalary: null,
      company: 'Acme',
      title: 'Staff Engineer',
      description: 'Desc',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'senior',
      postedAt: new Date('2026-10-05T00:00:00Z'),
      firstSeenAt: new Date('2026-10-01T00:00:00Z'),
      lastSeenAt: new Date('2026-10-01T00:00:00Z'),
      createdAt: new Date('2026-10-01T00:00:00Z'),
      updatedAt: new Date('2026-10-01T00:00:00Z'),
    };
    const job2 = {
      ...baseJob,
      id: 'job-2',
      sourceJobId: 'ext-2',
      deduplicationKey: 'k2',
      postedAt: new Date('2026-10-06T00:00:00Z'),
    };

    prismaMock.$queryRaw.mockResolvedValueOnce([{ total: 45, ids: ['score-job2', 'score-job1'] }]);
    // Intentionally return rows out of order to verify ordering follows ids returned by SQL
    prismaMock.jobScore.findMany.mockResolvedValueOnce([
      {
        id: 'score-job1',
        jobId: 'job-1',
        userId: 'user-1',
        score: 0.85,
        coarseScore: 0.8,
        verdict: 'PRIORITIZE',
        explanation: 'Older postedAt',
        matchedSkills: '[]',
        missingSkills: '[]',
        reportData: null,
        breakdown: null,
        rankingVersion: 'gemini-v2',
        scoredAt: new Date('2026-10-02T02:00:00Z'),
        job: baseJob,
      },
      {
        id: 'score-job2',
        jobId: 'job-2',
        userId: 'user-1',
        score: 0.85,
        coarseScore: 0.85,
        verdict: 'PRIORITIZE',
        explanation: 'Newer postedAt',
        matchedSkills: '[]',
        missingSkills: '[]',
        reportData: null,
        breakdown: null,
        rankingVersion: 'gemini-v2',
        scoredAt: new Date('2026-10-02T00:00:00Z'),
        job: job2,
      },
    ]);

    const ranked = await repo.findRanked({ userId: 'user-1', minScore: 0.7, limit: 2, offset: 0 });
    expect(ranked.total).toBe(45);
    expect(ranked.limit).toBe(2);
    expect(ranked.offset).toBe(0);
    expect(ranked.hasMore).toBe(true);
    expect(ranked.items.map((item) => item.jobId)).toEqual(['job-2', 'job-1']);
    expect(prismaMock.jobScore.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['score-job2', 'score-job1'] } },
      include: { job: true },
    });
    const { text: rankedText, values: rankedValues } = flattenQueryRawCall(
      prismaMock.$queryRaw.mock.calls[0],
    );
    expect(rankedText).toContain('WHERE "score" >= ?::double precision');
    expect(rankedValues).toEqual(['user-1', 'user-1', 0.7, 2, 0]);
  });

  it('findRanked preserves total count when offset exceeds available rows', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ total: 12, ids: [] }]);

    const ranked = await repo.findRanked({ userId: 'user-1', limit: 20, offset: 40 });
    expect(ranked).toEqual({
      items: [],
      total: 12,
      limit: 20,
      offset: 40,
      hasMore: false,
    });
    expect(prismaMock.jobScore.findMany).not.toHaveBeenCalled();
  });

  it('findRanked applies workModes, seniority, postedWithin, and confirmedSponsorOnly filters in SQL', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ total: 3, ids: [] }]);

    await repo.findRanked({
      userId: 'user-1',
      minScore: 0.8,
      workModes: ['remote', 'hybrid'],
      seniority: ['senior', 'lead'],
      postedWithin: '7d',
      confirmedSponsorOnly: true,
      limit: 20,
      offset: 0,
    });

    const { text, values } = flattenQueryRawCall(prismaMock.$queryRaw.mock.calls[0]);
    expect(text).toContain('"score" >= ?::double precision');
    expect(text).toContain('"workMode" IN (?,?)');
    expect(text).toContain('"seniority" IN (?,?)');
    expect(text).toContain('"postedAt" >= ?');
    expect(text).toContain("(\"feasibilityData\"::jsonb -> 'sponsorship' ->> 'status') IN (?,?,?)");
    expect(values).toEqual(
      expect.arrayContaining([
        'user-1',
        0.8,
        'remote',
        'hybrid',
        'senior',
        'lead',
        'verified_active',
        'verified_historical',
        'jd_confirmed',
        20,
        0,
      ]),
    );
    const dateArg = values.find((v) => v instanceof Date) as Date | undefined;
    expect(dateArg).toBeInstanceOf(Date);
  });

  it('getRankedFacets aggregates latest-per-job facet counts scoped to userId', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        total: 100,
        score6: 40,
        score7: 25,
        score8: 10,
        score9: 2,
        wmRemote: 30,
        wmHybrid: 15,
        wmOnsite: 5,
        senEntry: 8,
        senMid: 0,
        senSenior: 40,
        senLead: 12,
        posted24h: 3,
        posted7d: 20,
        posted30d: 80,
        confirmedSponsor: 0,
      },
    ]);

    const facets = await repo.getRankedFacets('user-1');

    const { text, values } = flattenQueryRawCall(prismaMock.$queryRaw.mock.calls[0]);
    expect(text).toContain('DISTINCT ON (js."jobId")');
    expect(text).toContain('FILTER (WHERE "workMode" = \'remote\')');
    expect(values).toEqual(
      expect.arrayContaining(['user-1', 'verified_active', 'verified_historical', 'jd_confirmed']),
    );
    expect(facets).toEqual({
      total: 100,
      minScore: { '0.6': 40, '0.7': 25, '0.8': 10, '0.9': 2 },
      workModes: { remote: 30, hybrid: 15, onsite: 5 },
      seniority: { entry: 8, mid: 0, senior: 40, lead: 12 },
      postedWithin: { '24h': 3, '7d': 20, '30d': 80 },
      confirmedSponsor: 0,
    });
  });

  it('findUnranked scopes scores: { none: { userId } } when userId is specified so one user scoring does not hide shared jobs', async () => {
    prismaMock.job.findMany.mockResolvedValueOnce([]);

    await repo.findUnranked(15, 'user-2');

    expect(prismaMock.job.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ ownerUserId: 'user-2' }, { ownerUserId: null }],
          scores: { none: { userId: 'user-2' } },
        }),
      }),
    );
  });

  it('findDetailById hydrates notes, matching cachedTranslation, and tailoredDocuments', async () => {
    const desc = 'Entwicklung von Treibern.';
    prismaMock.job.findFirst.mockResolvedValueOnce({
      id: 'job-de',
      sourceId: 'extension',
      sourceJobId: null,
      ownerUserId: 'user-1',
      deduplicationKey: 'k-de',
      canonicalUrl: 'https://jember.de/jobs/1',
      applyUrl: null,
      rawSalary: null,
      company: 'jember GmbH',
      title: 'Software Engineer',
      description: desc,
      location: 'Munich',
      workMode: 'hybrid',
      employmentType: 'full_time',
      seniority: 'mid',
      postedAt: null,
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prismaMock.jobScore.findFirst.mockResolvedValueOnce(null);
    prismaMock.jobApplication.findUnique.mockResolvedValueOnce(null);
    prismaMock.jobNote.findMany.mockResolvedValueOnce([
      {
        id: 'n1',
        userId: 'user-1',
        jobId: 'job-de',
        content: 'Note 1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    prismaMock.jobTranslation.findUnique.mockResolvedValueOnce({
      jobId: 'job-de',
      targetLang: 'en',
      sourceHash: hashJobDescription(desc),
      detectedLang: 'de',
      translatedText: 'Driver development.',
      provider: 'gemini',
      model: 'gemini-2.0-flash',
    });
    prismaMock.jobTailoredDocument.findMany.mockResolvedValueOnce([
      {
        id: 'td-cl',
        jobId: 'job-de',
        kind: 'cover_letter',
        contentJson: JSON.stringify({ subjectLine: 'App', groundedHighlights: ['C++'] }),
        contentMarkdown: 'Dear Hiring Team,',
        provider: 'gemini',
        model: 'gemini-2.0-flash',
        updatedAt: new Date(),
      },
    ]);

    const detail = await repo.findDetailById('job-de', 'user-1');

    expect(detail?.notes).toHaveLength(1);
    expect(detail?.cachedTranslation?.translatedDescription).toBe('Driver development.');
    expect(detail?.tailoredDocuments?.coverLetter?.subjectLine).toBe('App');
    expect(detail?.tailoredDocuments?.tailoredResume).toBeNull();
  });
});
