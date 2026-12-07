import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { NormalizedJob } from '@next-opportunity/shared-types';
import { AppModule } from './../src/app.module';
import { AppConfig } from '../src/config/configuration';
import { buildEncryptedOAuthState } from '../src/common/crypto/oauth-state.util';
import { GoogleDriveStorageProvider } from '../src/documents/storage/google-drive.storage-provider';
import { JobSourceConnector } from '../src/job-sources/contracts/job-source-connector';
import { JobSourceRegistry } from '../src/job-sources/registry/job-source.registry';
import { RankingProvider } from '../src/ranking/contracts/ranking-provider';
import { BaselineRanker } from '../src/ranking/baseline.ranker';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { PrismaService } from '../src/storage/prisma.service';

function createOfflineJobConnector(jobs: NormalizedJob<Date>[]): JobSourceRegistry {
  const connector: JobSourceConnector = {
    sourceId: 'arbeitnow',
    displayName: 'E2E Offline Stub Connector',
    fetchJobs: async () => jobs,
  };
  return new JobSourceRegistry([connector]);
}

describe('Next-Opportunity (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let testUserId: string;
  let authToken: string;
  const previousSlackWebhook = process.env.SLACK_WEBHOOK_URL;
  const e2eStubJobs: NormalizedJob<Date>[] = [
    {
      sourceId: 'arbeitnow',
      sourceJobId: 'e2e-stub-1',
      canonicalUrl: 'https://e2e-jobs.example.com/staff-ts-engineer',
      applyUrl: 'https://e2e-jobs.example.com/staff-ts-engineer/apply',
      rawSalary: '$180k - $210k',
      company: 'Acme Cloud',
      title: 'Staff TypeScript Engineer',
      description: 'Build distributed TypeScript services, NestJS APIs, and React interfaces.',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      seniority: 'staff',
      postedAt: new Date('2026-10-01T00:00:00Z'),
    },
  ];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RankingProvider)
      .useClass(BaselineRanker)
      .overrideProvider(JobSourceRegistry)
      .useValue(createOfflineJobConnector(e2eStubJobs))
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();

    // Authenticate e2e test agent with valid JWT
    prisma = app.get(PrismaService);
    const jwtService = app.get(JwtService);

    const testUser = await prisma.user.upsert({
      where: { email: 'e2e-tester@example.com' },
      update: {},
      create: {
        email: 'e2e-tester@example.com',
        role: 'admin',
        profile: {
          create: {
            name: 'E2E Tester',
          },
        },
      },
    });

    testUserId = testUser.id;
    authToken = jwtService.sign({
      sub: testUser.id,
      email: testUser.email,
      role: testUser.role,
    });
  });

  afterAll(async () => {
    try {
      if (previousSlackWebhook === undefined) {
        delete process.env.SLACK_WEBHOOK_URL;
      } else {
        process.env.SLACK_WEBHOOK_URL = previousSlackWebhook;
      }
      if (prisma && testUserId) {
        await prisma.sourceRunResult.deleteMany({
          where: { searchRun: { preferences: { userId: testUserId } } },
        });
        await prisma.searchRun.deleteMany({
          where: { preferences: { userId: testUserId } },
        });
        await prisma.job.deleteMany({
          where: {
            OR: [
              { ownerUserId: testUserId },
              { sourceJobId: { in: ['e2e-stub-1', 'lookup-e2e-1'] } },
            ],
          },
        });
        await prisma.user.deleteMany({ where: { id: testUserId } });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  describe('/health (GET)', () => {
    it('should return health status and propagate x-trace-id header', async () => {
      const res = await request(app.getHttpServer()).get('/health').expect(200);

      expect(res.body).toHaveProperty('status', 'ok');
      expect(res.body).toHaveProperty('info.database.status', 'up');
      expect(res.headers).toHaveProperty('x-trace-id');
      expect(res.headers['x-trace-id']).toMatch(/^req-[a-f0-9]{8}$/);
    });

    it('should respect and echo client-provided x-trace-id header', async () => {
      const res = await request(app.getHttpServer())
        .get('/health')
        .set('x-trace-id', 'client-trace-12345')
        .expect(200);

      expect(res.headers['x-trace-id']).toBe('client-trace-12345');
    });
  });

  describe('/search/run (POST) and /search/jobs (GET)', () => {
    it('should trigger a search run and retrieve discovered jobs wrapped in ApiResponse', async () => {
      const runRes = await request(app.getHttpServer())
        .post('/search/run')
        .set('Authorization', `Bearer ${authToken}`)
        .send({})
        .expect(200);

      expect(runRes.body.success).toBe(true);
      expect(runRes.body.statusCode).toBe(200);
      expect(runRes.body.data).toHaveProperty('searchRunId');
      expect(runRes.body.data).toHaveProperty('status');
      expect(runRes.body.data.totalDiscovered).toBeGreaterThan(0);

      const jobsRes = await request(app.getHttpServer())
        .get('/search/jobs')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(jobsRes.body.success).toBe(true);
      expect(Array.isArray(jobsRes.body.data)).toBe(true);
      expect(jobsRes.body.data.length).toBeGreaterThan(0);

      const firstJob = jobsRes.body.data[0];
      const singleJobRes = await request(app.getHttpServer())
        .get(`/search/jobs/${firstJob.id}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(singleJobRes.body.success).toBe(true);
      expect(singleJobRes.body.data.id).toBe(firstJob.id);
    });

    it('should return 404 wrapped in ApiErrorResponse for non-existent job ID', async () => {
      const res = await request(app.getHttpServer())
        .get('/search/jobs/non-existent-id')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(404);

      expect(res.body.success).toBe(false);
      expect(res.body.statusCode).toBe(404);
      expect(res.body.data).toBeNull();
      expect(res.body.error).toBe('Not Found');
      expect(res.body).toHaveProperty('traceId');
      expect(res.body).toHaveProperty('timestamp');
    });

    it('should inspect ranking queue status and trigger batch processing', async () => {
      const statusRes = await request(app.getHttpServer())
        .get('/search/ranking/status')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(statusRes.body.success).toBe(true);
      expect(statusRes.body.data).toHaveProperty('pending');
      expect(statusRes.body.data).toHaveProperty('inFlight');
      expect(statusRes.body.data).toHaveProperty('deadLetter');

      const processRes = await request(app.getHttpServer())
        .post('/search/ranking/process')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(processRes.body.success).toBe(true);
      expect(processRes.body.data).toHaveProperty('status', 'ok');
      expect(typeof processRes.body.data.processed).toBe('number');
    });
  });

  describe('/documents/storage-accounts (POST validation)', () => {
    it('should return 400 Bad Request with structured issues for invalid provider discriminator', async () => {
      const res = await request(app.getHttpServer())
        .post('/documents/storage-accounts')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ provider: 's33' })
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.data).toBeNull();
      expect(res.body).toHaveProperty('statusCode', 400);
      expect(res.body).toHaveProperty('error', 'Bad Request');
      expect(res.body).toHaveProperty('message', 'Validation failed');
      expect(Array.isArray(res.body.issues)).toBe(true);
      expect(res.body.issues).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: 'provider' })]),
      );
      expect(res.headers).toHaveProperty('x-trace-id');
      expect(res.body.traceId).toBeDefined();
    });

    it('should enforce provider-specific required fields via discriminated union', async () => {
      const res = await request(app.getHttpServer())
        .post('/documents/storage-accounts')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          provider: 'google_drive',
          accountIdentifier: 'user@gmail.com',
          credentials: {},
        })
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.data).toBeNull();
      expect(res.body.issues).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: 'credentials.accessToken' })]),
      );
    });
  });

  describe('Audit Regression Flows (feedback 404, exact URL lookup, relative OAuth callback)', () => {
    it('returns 404 Not Found when submitting feedback for a non-existent job ID', async () => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/T00/B00/E2ETEST';

      const res = await request(app.getHttpServer())
        .post('/jobs/feedback')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          jobId: '00000000-0000-4000-8000-000000000404',
          feedback: 'Missing role context',
          pageMarkdown: '# Non-existent job',
        })
        .expect(404);

      expect(res.body.success).toBe(false);
      expect(res.body.statusCode).toBe(404);
    });

    it('performs exact normalized URL lookup without false prefix matches', async () => {
      await request(app.getHttpServer())
        .post('/jobs/user-ingest')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          sourceJobId: 'lookup-e2e-1',
          canonicalUrl: 'https://lookup-e2e.example.com/careers/staff-role?utm_source=newsletter',
          company: 'Lookup Corp',
          title: 'Staff Lookup Engineer',
          description: 'TypeScript backend distributed systems role.',
        })
        .expect(200);

      const exactMatch = await request(app.getHttpServer())
        .get('/jobs/lookup')
        .query({
          url: 'https://lookup-e2e.example.com/careers/staff-role?utm_source=linkedin',
        })
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(exactMatch.body.success).toBe(true);
      expect(exactMatch.body.data.exists).toBe(true);
      expect(exactMatch.body.data.job.title).toBe('Staff Lookup Engineer');

      const partialPrefixMiss = await request(app.getHttpServer())
        .get('/jobs/lookup')
        .query({ url: 'https://lookup-e2e.example.com/careers/staff-rol' })
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(partialPrefixMiss.body.success).toBe(true);
      expect(partialPrefixMiss.body.data.exists).toBe(false);
      expect(partialPrefixMiss.body.data.job).toBeNull();
    });

    it('redirects Google OAuth callback safely to relative returnUrl preserving path', async () => {
      const configService = app.get(ConfigService<AppConfig, true>);
      const encryptionKey = configService.get('ENCRYPTION_KEY', { infer: true });
      const frontendOrigin = (
        configService.get('FRONTEND_URL', { infer: true }) || 'http://localhost:5173'
      ).replace(/\/+$/, '');
      const state = buildEncryptedOAuthState(
        {
          userId: testUserId,
          returnUrl: '/profile?tab=connections',
          purpose: 'google_drive',
        },
        encryptionKey,
      );

      const googleProvider = app.get(GoogleDriveStorageProvider);
      const exchangeSpy = jest.spyOn(googleProvider, 'exchangeAuthCode').mockResolvedValueOnce({
        accessToken: 'e2e-oauth-access-token',
        refreshToken: 'e2e-oauth-refresh-token',
        tokenExpiry: new Date(Date.now() + 3600_000),
        email: 'e2e-tester@example.com',
        appFolderId: 'e2e-folder-id',
      });

      try {
        const res = await request(app.getHttpServer())
          .get('/documents/google/callback')
          .query({ code: 'e2e-auth-code', state })
          .expect(302);

        expect(res.headers.location).toBe(
          `${frontendOrigin}/profile?tab=connections&drive_connected=true`,
        );
      } finally {
        exchangeSpy.mockRestore();
      }
    });
  });
});
