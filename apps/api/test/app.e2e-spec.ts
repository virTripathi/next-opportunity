import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';

import { RankingProvider } from '../src/ranking/contracts/ranking-provider';
import { BaselineRanker } from '../src/ranking/baseline.ranker';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { PrismaService } from '../src/storage/prisma.service';
import { JwtService } from '@nestjs/jwt';

describe('Next-Opportunity (e2e)', () => {
  let app: INestApplication;
  let authToken: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RankingProvider)
      .useClass(BaselineRanker)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();

    // Authenticate e2e test agent with valid JWT
    const prisma = app.get(PrismaService);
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

    authToken = jwtService.sign({
      sub: testUser.id,
      email: testUser.email,
      role: testUser.role,
    });
  });

  afterAll(async () => {
    if (app) {
      const prisma = app.get(PrismaService);
      await prisma.user.deleteMany({ where: { email: 'e2e-tester@example.com' } });
      await app.close();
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
});
