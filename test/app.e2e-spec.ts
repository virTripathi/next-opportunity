import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';

describe('Next-Opportunity (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('/health (GET)', () => {
    it('should return health status', async () => {
      const res = await request(app.getHttpServer()).get('/health').expect(200);

      expect(res.body).toHaveProperty('status', 'ok');
      expect(res.body).toHaveProperty('info.database.status', 'up');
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
  });
});
