import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { NormalizedJob } from '@runglane/shared-types';
import { DocumentsService } from '../src/documents/documents.service';
import { BoardConnector } from '../src/job-sources/connectors/board.connector';
import { AppModule } from '../src/app.module';
import { JobSourceConnector } from '../src/job-sources/contracts/job-source-connector';
import { JobSourceRegistry } from '../src/job-sources/registry/job-source.registry';
import { RankingProvider } from '../src/ranking/contracts/ranking-provider';
import { BaselineRanker } from '../src/ranking/baseline.ranker';
import { RankingWorkerService } from '../src/ranking/queue/ranking-worker.service';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { PrismaService } from '../src/storage/prisma.service';

describe('Security & Multi-Tenant BOLA Isolation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let userA: { id: string; email: string; role: string };
  let userB: { id: string; email: string; role: string };
  let adminUser: { id: string; email: string; role: string };
  let tokenA: string;
  let tokenB: string;
  let adminToken: string;
  let docAId: string;
  let jobAId: string;
  let prefAId: string;
  let prefBId: string;
  const sharedSourceJobId = 'bola-shared-job-1';
  const offlineSharedJobs: NormalizedJob<Date>[] = [
    {
      sourceId: 'arbeitnow',
      sourceJobId: sharedSourceJobId,
      canonicalUrl: 'https://shared-bola.example.com/jobs/staff-ts',
      applyUrl: 'https://shared-bola.example.com/jobs/staff-ts/apply',
      rawSalary: '$170k - $200k',
      company: 'Shared Tech',
      title: 'Staff TypeScript Engineer',
      description: 'TypeScript Node.js React remote architecture.',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'staff',
      postedAt: new Date('2026-10-01T00:00:00Z'),
    },
  ];

  beforeAll(async () => {
    const offlineConnector: JobSourceConnector = {
      sourceId: 'arbeitnow',
      displayName: 'BOLA E2E Stub Connector',
      fetchJobs: async () => offlineSharedJobs,
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RankingProvider)
      .useClass(BaselineRanker)
      .overrideProvider(JobSourceRegistry)
      .useValue(new JobSourceRegistry([offlineConnector]))
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);

    userA = await prisma.user.create({
      data: { email: 'bola-a@example.com', role: 'user', profile: { create: { name: 'User A' } } },
    });
    userB = await prisma.user.create({
      data: { email: 'bola-b@example.com', role: 'user', profile: { create: { name: 'User B' } } },
    });
    adminUser = await prisma.user.create({
      data: {
        email: 'bola-admin@example.com',
        role: 'admin',
        profile: { create: { name: 'Ops Admin' } },
      },
    });

    tokenA = jwtService.sign({ sub: userA.id, email: userA.email, role: userA.role });
    tokenB = jwtService.sign({ sub: userB.id, email: userB.email, role: userB.role });
    adminToken = jwtService.sign({
      sub: adminUser.id,
      email: adminUser.email,
      role: adminUser.role,
    });

    const docA = await prisma.userDocument.create({
      data: {
        userId: userA.id,
        type: 'cv',
        title: 'User A Confidential Resume',
        storageProvider: 'local',
        storageKey: 'user-a-cv.md',
        fileName: 'cv.md',
        mimeType: 'text/markdown',
      },
    });
    docAId = docA.id;

    const jobA = await prisma.job.create({
      data: {
        sourceId: 'extension-ingest',
        sourceJobId: 'ext-bola-1',
        ownerUserId: userA.id,
        deduplicationKey: `bola-test-${Date.now()}`,
        canonicalUrl: 'https://acme.example.com/jobs/secret-role',
        company: 'Acme',
        title: 'Private Ingested Role',
      },
    });
    jobAId = jobA.id;

    const prefA = await prisma.searchPreferences.create({
      data: {
        userId: userA.id,
        name: 'User A Prefs',
        targetTitles: '["Staff TypeScript Engineer"]',
        skills: '["TypeScript","Node.js","React"]',
        locations: '["Remote"]',
        workModes: '["remote"]',
        seniority: '["staff"]',
        excludedCompanies: '[]',
        excludedKeywords: '[]',
      },
    });
    prefAId = prefA.id;

    const prefB = await prisma.searchPreferences.create({
      data: {
        userId: userB.id,
        name: 'User B Prefs',
        targetTitles: '["Staff Backend Engineer"]',
        skills: '["TypeScript","Rust","Kubernetes","GraphQL"]',
        locations: '["Remote"]',
        workModes: '["remote"]',
        seniority: '["staff"]',
        excludedCompanies: '[]',
        excludedKeywords: '[]',
      },
    });
    prefBId = prefB.id;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const prefIds = [prefAId, prefBId].filter(Boolean);
        await prisma.sourceRunResult.deleteMany({
          where: { searchRun: { preferencesId: { in: prefIds } } },
        });
        await prisma.searchRun.deleteMany({
          where: { preferencesId: { in: prefIds } },
        });
        await prisma.user.deleteMany({
          where: {
            email: { in: ['bola-a@example.com', 'bola-b@example.com', 'bola-admin@example.com'] },
          },
        });
        await prisma.job.deleteMany({
          where: {
            OR: [{ id: jobAId }, { sourceJobId: sharedSourceJobId }],
          },
        });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('blocks User B and admins from reading or deleting User A personal documents (403)', async () => {
    await request(app.getHttpServer())
      .get(`/documents/${docAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/documents/${docAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/documents/${docAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/documents/${docAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/documents/${docAId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
  });

  it('serializes primary CV changes and restores the previous choice on failure', async () => {
    const docs = app.get(DocumentsService);
    const copy = await prisma.userDocument.create({
      data: {
        userId: userA.id,
        type: 'cv',
        title: 'Replacement',
        storageProvider: 'local',
        storageKey: 'replace.md',
        fileName: 'replace.md',
        mimeType: 'text/markdown',
      },
    });
    const primaries = () =>
      prisma.userDocument.findMany({ where: { userId: userA.id, type: 'cv', isPrimary: true } });
    await Promise.all([docs.setPrimaryDocument(docAId), docs.setPrimaryDocument(copy.id)]);
    const before = await primaries();
    expect(before).toHaveLength(1);
    const lookup = jest
      .spyOn(docs, 'getDocumentById')
      .mockResolvedValueOnce({ ...before[0], id: 'nonexistent' });
    try {
      await expect(docs.setPrimaryDocument('nonexistent')).rejects.toThrow();
      expect(await primaries()).toEqual(before);
    } finally {
      lookup.mockRestore();
    }
  });

  it('distinguishes stale postings from fresh nonmatches and empty boards', async () => {
    const connector = new BoardConnector('lever', prisma);
    const search = () =>
      connector.fetchJobs({ targetTitles: ['Architect'] } as Parameters<
        typeof connector.fetchJobs
      >[0]);
    const id = 'lever:test-expiry';
    await prisma.jobBoard.create({
      data: {
        id,
        sourceId: 'lever',
        region: 'global',
        slug: 'test-expiry',
        verifiedAt: new Date(),
        postings: { create: { title: 'Developer', sourceJobId: '1', payload: {} } },
      },
    });
    try {
      await expect(search()).resolves.toEqual([]);
      await prisma.jobBoard.update({
        where: { id },
        data: { verifiedAt: new Date(Date.now() - 49 * 3600000) },
      });
      await expect(search()).rejects.toThrow(/current verified boards/);
      await prisma.jobBoard.update({
        where: { id },
        data: { postings: { deleteMany: {} }, nextCheck: new Date(Date.now() + 86400000) },
      });
      await expect(search()).resolves.toEqual([]);
      await prisma.jobBoard.update({
        where: { id },
        data: { nextCheck: new Date(Date.now() - 1000) },
      });
      await expect(search()).rejects.toThrow(/current verified boards/);
    } finally {
      await prisma.jobBoard.delete({ where: { id } });
    }
  });

  it('keeps bookmarks separate from progressed applications and campaigns', async () => {
    const track = (status: string) =>
      request(app.getHttpServer())
        .post('/jobs/applications')
        .set('Authorization', 'Bearer ' + tokenA)
        .send({ jobId: jobAId, status });
    await track('SAVED').expect(201);
    const row = await prisma.jobApplication.findFirstOrThrow({
      where: { userId: userA.id, jobId: jobAId },
    });
    const remove = () =>
      request(app.getHttpServer())
        .delete('/jobs/applications/' + row.id + '/bookmark')
        .set('Authorization', 'Bearer ' + tokenA);
    await remove().expect(200);
    const campaign = await prisma.outreachCampaign.create({
      data: { userId: userA.id, jobApplicationId: row.id },
    });
    for (const stage of ['APPLIED', 'INTERVIEWING', 'OFFERED', 'REJECTED']) {
      await track(stage).expect(201);
      const read = () => prisma.jobApplication.findUniqueOrThrow({ where: { id: row.id } });
      const before = await read();
      await track('SAVED').expect(409);
      await remove().expect(409);
      await track('VIEWED').expect(201);
      expect(await read()).toEqual(before);
      expect(await prisma.outreachCampaign.findUnique({ where: { id: campaign.id } })).toBeTruthy();
    }
  });

  it('requires authentication on POST /jobs/missed-job', async () => {
    await request(app.getHttpServer())
      .post('/jobs/missed-job')
      .send({ url: 'https://careers.example.com/job/123' })
      .expect(401);
  });

  it('prevents User B from accessing User A private ingested job via search', async () => {
    await request(app.getHttpServer())
      .get(`/search/jobs/${jobAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);
  });

  it('blocks User B from running search with User A preferencesId', async () => {
    await request(app.getHttpServer())
      .post('/search/run')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ preferencesId: prefAId })
      .expect(403);
  });

  it('blocks cross-site cookie mutations when Origin is untrusted', async () => {
    await request(app.getHttpServer())
      .put('/profile')
      .set('Cookie', [`access_token=${tokenA}`])
      .set('Origin', 'https://attacker.example.com')
      .send({ name: 'Hijacked' })
      .expect(403);

    await request(app.getHttpServer())
      .put('/profile')
      .set('Cookie', [`access_token=${tokenA}`])
      .set('x-switch-key', 'untrusted-spoofed-switch-key')
      .set('Origin', 'https://attacker.example.com')
      .send({ name: 'Hijacked' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .set('Cookie', ['refresh_token=fake-cookie-token'])
      .set('Authorization', 'Bearer invalid-spoof-token')
      .set('Origin', 'https://attacker.example.com')
      .send({})
      .expect(403);

    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', ['refresh_token=fake-cookie-token'])
      .set('Authorization', 'Bearer invalid-spoof-token')
      .set('Origin', 'https://attacker.example.com')
      .send({})
      .expect(403);
  });

  it('keeps GET /outreach/resolve read-only and performs mutations on POST /outreach/resolve', async () => {
    await request(app.getHttpServer())
      .get('/outreach/resolve')
      .query({
        profileUrl: 'https://www.linkedin.com/in/e2e-readonly-check',
        platform: 'linkedin',
        fullName: 'Read Only Person',
        connectionDegree: '1st',
      })
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const afterGetCount = await prisma.networkConnection.count({ where: { userId: userA.id } });
    expect(afterGetCount).toBe(0);

    await request(app.getHttpServer())
      .post('/outreach/resolve')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        profileUrl: 'https://www.linkedin.com/in/e2e-readonly-check',
        platform: 'linkedin',
        fullName: 'Read Only Person',
        connectionDegree: '1st',
      })
      .expect(200);

    const afterPostCount = await prisma.networkConnection.count({ where: { userId: userA.id } });
    expect(afterPostCount).toBe(1);
  });

  it('isolates multi-user search scoring and RankingWorkerService tasks across tenants', async () => {
    await request(app.getHttpServer())
      .post('/search/run')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ preferencesId: prefAId })
      .expect(200);

    await request(app.getHttpServer())
      .post('/search/run')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ preferencesId: prefBId })
      .expect(200);

    // Non-admin User B cannot trigger global admin ranking queue sweep
    await request(app.getHttpServer())
      .post('/search/ranking/process')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(403);

    // User B processes only their own queued batch; User A's private job stays un-touched by User B
    await request(app.getHttpServer())
      .post('/search/ranking/process-user')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/search/ranking/process-user')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const sharedJob = await prisma.job.findFirstOrThrow({
      where: { sourceJobId: sharedSourceJobId },
    });

    // RankingWorkerService global pass evaluates User A's unranked private job strictly against User A prefs
    const worker = app.get(RankingWorkerService);
    await worker.processNextBatch();

    const [scoreA, scoreB, privateJobScoreForB] = await Promise.all([
      prisma.jobScore.findFirst({
        where: { jobId: sharedJob.id, userId: userA.id },
        orderBy: { scoredAt: 'desc' },
      }),
      prisma.jobScore.findFirst({
        where: { jobId: sharedJob.id, userId: userB.id },
        orderBy: { scoredAt: 'desc' },
      }),
      prisma.jobScore.findFirst({
        where: { jobId: jobAId, userId: userB.id },
        orderBy: { scoredAt: 'desc' },
      }),
    ]);

    expect(scoreA).not.toBeNull();
    expect(scoreB).not.toBeNull();
    expect(scoreA!.score).toBeGreaterThan(scoreB!.score);
    expect(privateJobScoreForB).toBeNull();
  });
});
