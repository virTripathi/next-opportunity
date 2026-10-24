import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';

import { RankingProvider } from '../src/ranking/contracts/ranking-provider';
import { BaselineRanker } from '../src/ranking/baseline.ranker';

describe('Next-Opportunity (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RankingProvider)
      .useClass(BaselineRanker)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (app) {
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
    it('should trigger a search run and retrieve discovered jobs', async () => {
      const runRes = await request(app.getHttpServer()).post('/search/run').send({}).expect(200);

      expect(runRes.body).toHaveProperty('searchRunId');
      expect(runRes.body).toHaveProperty('status');
      expect(runRes.body.totalDiscovered).toBeGreaterThan(0);

      const jobsRes = await request(app.getHttpServer()).get('/search/jobs').expect(200);

      expect(Array.isArray(jobsRes.body)).toBe(true);
      expect(jobsRes.body.length).toBeGreaterThan(0);

      const firstJob = jobsRes.body[0];
      const singleJobRes = await request(app.getHttpServer())
        .get(`/search/jobs/${firstJob.id}`)
        .expect(200);

      expect(singleJobRes.body.id).toBe(firstJob.id);
    });

    it('should return 404 for non-existent job ID', async () => {
      await request(app.getHttpServer()).get('/search/jobs/non-existent-id').expect(404);
    });

    it('should inspect ranking queue status and trigger batch processing', async () => {
      const statusRes = await request(app.getHttpServer())
        .get('/search/ranking/status')
        .expect(200);

      expect(statusRes.body).toHaveProperty('pending');
      expect(statusRes.body).toHaveProperty('inFlight');
      expect(statusRes.body).toHaveProperty('deadLetter');

      const processRes = await request(app.getHttpServer())
        .post('/search/ranking/process')
        .expect(200);

      expect(processRes.body).toHaveProperty('status', 'ok');
      expect(typeof processRes.body.processed).toBe('number');
    });
  });
});
