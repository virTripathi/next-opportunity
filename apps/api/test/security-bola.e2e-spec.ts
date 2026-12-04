import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module';
import { RankingProvider } from '../src/ranking/contracts/ranking-provider';
import { BaselineRanker } from '../src/ranking/baseline.ranker';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { PrismaService } from '../src/storage/prisma.service';

describe('Security & Multi-Tenant BOLA Isolation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;
  let userA: { id: string; email: string; role: string };
  let userB: { id: string; email: string; role: string };
  let tokenA: string;
  let tokenB: string;
  let docAId: string;
  let jobAId: string;
  let prefAId: string;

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

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);

    userA = await prisma.user.create({
      data: { email: 'bola-a@example.com', role: 'user', profile: { create: { name: 'User A' } } },
    });
    userB = await prisma.user.create({
      data: { email: 'bola-b@example.com', role: 'user', profile: { create: { name: 'User B' } } },
    });

    tokenA = jwtService.sign({ sub: userA.id, email: userA.email, role: userA.role });
    tokenB = jwtService.sign({ sub: userB.id, email: userB.email, role: userB.role });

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
        targetTitles: '["Staff Engineer"]',
        skills: '["TypeScript"]',
        locations: '["Remote"]',
        workModes: '["remote"]',
        seniority: '["staff"]',
        excludedCompanies: '[]',
        excludedKeywords: '[]',
      },
    });
    prefAId = prefA.id;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { email: { in: ['bola-a@example.com', 'bola-b@example.com'] } },
      });
      await prisma.job.deleteMany({ where: { id: jobAId } });
    }
    if (app) {
      await app.close();
    }
  });

  it('blocks User B from reading or deleting User A documents (403)', async () => {
    await request(app.getHttpServer())
      .get(`/documents/${docAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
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

  it('prevents User B from accessing User A private ingested job via search or workspace', async () => {
    await request(app.getHttpServer())
      .get(`/search/jobs/${jobAId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(404);

    await request(app.getHttpServer())
      .post(`/documents/applications/${jobAId}/workspace`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(403);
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
  });
});
