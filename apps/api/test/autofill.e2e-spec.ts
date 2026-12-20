import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AppModule } from '../src/app.module';
import { RankingProvider } from '../src/ranking/contracts/ranking-provider';
import { BaselineRanker } from '../src/ranking/baseline.ranker';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';
import { PrismaService } from '../src/storage/prisma.service';
import { AppConfig } from '../src/config/configuration';

describe('AutofillModule (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let user1Token: string;
  let user2Token: string;
  let user1Id: string;
  let user2Id: string;
  let extensionKey: string;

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
    const jwtService = app.get(JwtService);
    const configService = app.get(ConfigService<AppConfig, true>);
    extensionKey = configService.get('EXTENSION_API_KEY', { infer: true });

    const u1 = await prisma.user.upsert({
      where: { email: 'autofill-u1@example.com' },
      update: { freeCvExtractionUsedAt: null },
      create: {
        email: 'autofill-u1@example.com',
        role: 'user',
        profile: { create: { name: 'Virat Tripathi' } },
      },
    });
    const u2 = await prisma.user.upsert({
      where: { email: 'autofill-u2@example.com' },
      update: { freeCvExtractionUsedAt: null },
      create: {
        email: 'autofill-u2@example.com',
        role: 'user',
        profile: { create: { name: 'Other User' } },
      },
    });

    user1Id = u1.id;
    user2Id = u2.id;
    user1Token = jwtService.sign({ sub: u1.id, email: u1.email, role: u1.role });
    user2Token = jwtService.sign({ sub: u2.id, email: u2.email, role: u2.role });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.user.deleteMany({
        where: { id: { in: [user1Id, user2Id].filter(Boolean) } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('rejects x-extension-key alone with 401 on /autofill/profile-bundle (no fallback bypass)', async () => {
    await request(app.getHttpServer())
      .get('/autofill/profile-bundle')
      .set('x-extension-key', extensionKey)
      .expect(401);
  });

  it('supports profile bundle upsert with optional EEO encryption and IDOR isolation on education', async () => {
    const initialRes = await request(app.getHttpServer())
      .get('/autofill/profile-bundle')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);

    expect(initialRes.body.data.autofillProfile.firstName).toBe('Virat');
    expect(initialRes.body.data.autofillProfile.lastName).toBe('Tripathi');

    const updateRes = await request(app.getHttpServer())
      .put('/autofill/profile')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        firstName: 'Virat',
        lastName: 'Tripathi',
        mobilePhone: '+91 9876543210',
        countryCode: 'IN',
        workAuthByCountry: { IN: { authorized: true, requiresSponsorship: false } },
        eeoPreferences: { gender: 'Male' },
        preferredDocFormat: 'pdf',
      })
      .expect(200);

    expect(updateRes.body.data.autofillProfile.mobilePhone).toBe('+91 9876543210');
    expect(updateRes.body.data.autofillProfile.eeoPreferences.gender).toBe('Male');

    const eduRes = await request(app.getHttpServer())
      .post('/autofill/education')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ institution: 'NIT', degree: 'B.Tech', fieldOfStudy: 'CS' })
      .expect(201);

    const eduId = eduRes.body.data.id;
    expect(eduRes.body.data.institution).toBe('NIT');

    // User 2 must receive 403 Forbidden trying to modify User 1's education
    await request(app.getHttpServer())
      .delete(`/autofill/education/${eduId}`)
      .set('Authorization', `Bearer ${user2Token}`)
      .expect(403);

    // User 1 can delete cleanly
    await request(app.getHttpServer())
      .delete(`/autofill/education/${eduId}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(204);
  });

  it('syncs autofill profile from uploaded CV and streams owned resume binary under Strict JWT + IDOR guard', async () => {
    const uploadRes = await request(app.getHttpServer())
      .post('/documents/upload')
      .set('Authorization', `Bearer ${user1Token}`)
      .field('title', 'Primary Full Stack CV')
      .field('type', 'cv')
      .field('isPrimary', 'true')
      .field('storageProvider', 'local')
      .attach(
        'file',
        Buffer.from(
          'Virat Tripathi\nBengaluru, India | +91 9876543210 | https://www.linkedin.com/in/virat-test\nNotice Period: 30 days\n## Languages\nEnglish (Fluent)',
        ),
        { filename: 'virat_cv.txt', contentType: 'text/plain' },
      )
      .expect(201);

    const docId = uploadRes.body.data.id;

    // Bundle now exposes resumes list and synced contact/city/country/notice fields
    const bundleRes = await request(app.getHttpServer())
      .get('/autofill/profile-bundle')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);

    expect(bundleRes.body.data.autofillProfile.city).toBe('Bengaluru');
    expect(bundleRes.body.data.autofillProfile.countryCode).toBe('IN');
    expect(bundleRes.body.data.autofillProfile.noticePeriodDays).toBe(30);
    expect(bundleRes.body.data.resumes.some((r: any) => r.id === docId)).toBe(true);

    // Owner can stream binary resume payload for DataTransfer file attachment
    const fileRes = await request(app.getHttpServer())
      .get(`/autofill/resumes/${docId}/file`)
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);

    expect(fileRes.body.data.fileName).toBe('virat_cv.txt');
    expect(Buffer.from(fileRes.body.data.base64, 'base64').toString('utf-8')).toContain(
      'Notice Period: 30 days',
    );

    // User 2 gets 403 Forbidden trying to download User 1's CV
    await request(app.getHttpServer())
      .get(`/autofill/resumes/${docId}/file`)
      .set('Authorization', `Bearer ${user2Token}`)
      .expect(403);

    // Subsequent extraction without BYOK fails fast with 428 BYOK_KEY_REQUIRED
    await request(app.getHttpServer())
      .post('/autofill/sync-from-cv')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ documentId: docId })
      .expect(428);

    // Readiness reflects consumed free first-CV extraction
    const readinessRes = await request(app.getHttpServer())
      .get('/profile/readiness')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);
    expect(readinessRes.body.data.freeCvExtractionAvailable).toBe(false);

    // Second CV upload without BYOK still stores the file cleanly without running extraction
    const secondUploadRes = await request(app.getHttpServer())
      .post('/documents/upload')
      .set('Authorization', `Bearer ${user1Token}`)
      .field('title', 'Second Stored CV')
      .field('type', 'cv')
      .field('isPrimary', 'false')
      .field('storageProvider', 'local')
      .attach('file', Buffer.from('Austin, Texas | Notice Period: 14 days'), {
        filename: 'second_cv.txt',
        contentType: 'text/plain',
      })
      .expect(201);
    const secondDocId = secondUploadRes.body.data.id;

    // User 2 uploads with skipAutoSync=true, then triggers manual sync-from-cv as 1st free extraction
    const u2UploadRes = await request(app.getHttpServer())
      .post('/documents/upload')
      .set('Authorization', `Bearer ${user2Token}`)
      .field('title', 'Deferred Sync CV')
      .field('type', 'cv')
      .field('isPrimary', 'true')
      .field('storageProvider', 'local')
      .field('skipAutoSync', 'true')
      .attach('file', Buffer.from('Berlin, Germany | +49 170 1234567'), {
        filename: 'u2_cv.txt',
        contentType: 'text/plain',
      })
      .expect(201);
    const u2DocId = u2UploadRes.body.data.id;

    await request(app.getHttpServer())
      .post('/autofill/sync-from-cv')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ documentId: u2DocId })
      .expect(200);

    // Cleanup uploaded documents
    await request(app.getHttpServer())
      .delete(`/documents/${docId}?deleteFromStorage=true`)
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(204);
    await request(app.getHttpServer())
      .delete(`/documents/${secondDocId}?deleteFromStorage=true`)
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(204);
    await request(app.getHttpServer())
      .delete(`/documents/${u2DocId}?deleteFromStorage=true`)
      .set('Authorization', `Bearer ${user2Token}`)
      .expect(204);
  });

  it('persists submitted AI/manual answers into ApplicationAnswer, increments reuse count, and enforces IDOR guard', async () => {
    // Requires strict JWT (x-extension-key alone rejected on AI suggest & answers batch)
    await request(app.getHttpServer())
      .post('/autofill/ai-suggest')
      .set('x-extension-key', extensionKey)
      .send({ fields: [{ fieldKey: 'f1', label: 'Why Syfe?', controlKind: 'textarea' }] })
      .expect(401);

    await request(app.getHttpServer())
      .post('/autofill/answers/batch')
      .set('x-extension-key', extensionKey)
      .send({ answers: [{ questionText: 'Why Syfe?', answerText: 'Mission alignment' }] })
      .expect(401);

    const saveRes = await request(app.getHttpServer())
      .post('/autofill/answers/batch')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        answers: [
          {
            questionText: 'Please share an example of how you leveraged AI?',
            answerText: 'Built automated code triage saving 6h/week.',
            source: 'ai_draft',
            answerFormat: 'text',
          },
        ],
        jobTitle: 'Full Stack Developer',
        company: 'Syfe',
      })
      .expect(200);

    expect(saveRes.body.data.savedCount).toBe(1);
    const ansId = saveRes.body.data.answers[0].id;
    expect(saveRes.body.data.answers[0].usageCount).toBe(1);

    // Re-saving normalized duplicate increments usageCount instead of creating a duplicate
    const updateRes = await request(app.getHttpServer())
      .post('/autofill/answers/batch')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        answers: [
          {
            questionText: 'Please share an example of how you leveraged AI*',
            answerText: 'Built automated LLM workflows at Acme Cloud.',
            source: 'ai_draft',
            answerFormat: 'text',
          },
        ],
        company: 'Syfe',
      })
      .expect(200);

    expect(updateRes.body.data.answers[0].id).toBe(ansId);
    expect(updateRes.body.data.answers[0].usageCount).toBe(2);

    // Included in profile bundle for $0 deterministic reuse on future forms
    const bundleRes = await request(app.getHttpServer())
      .get('/autofill/profile-bundle')
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(200);

    expect(bundleRes.body.data.savedAnswers.some((a: any) => a.id === ansId)).toBe(true);

    // User 2 must receive 403 Forbidden trying to delete User 1's answer
    await request(app.getHttpServer())
      .delete(`/autofill/answers/${ansId}`)
      .set('Authorization', `Bearer ${user2Token}`)
      .expect(403);

    // User 1 can delete cleanly
    await request(app.getHttpServer())
      .delete(`/autofill/answers/${ansId}`)
      .set('Authorization', `Bearer ${user1Token}`)
      .expect(204);
  });
});
