import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { randomUUID, createHash } from 'node:crypto';
import request from 'supertest';
import { AuthModule } from '../src/auth/auth.module';
import { PrismaService } from '../src/storage/prisma.service';
import { TransactionalMailService } from '../src/mail/transactional-mail.service';
import { GlobalExceptionFilter } from '../src/common/filters/global-exception.filter';

describe('Hosted beta registration', () => {
  let app: INestApplication;
  let db: PrismaService;
  const send = jest.fn().mockResolvedValue({ state: 'accepted', messageId: 'test' });
  const id = randomUUID();
  const email = id + '@example.test';
  const owner = 'owner-' + email;
  const password = 'long unique password ' + id;
  const registration = { email, password, name: 'Beta' };
  const token = () => send.mock.calls.at(-1)![0].text.split('#')[1].slice(0, 64);
  const post = (path: string, body: object) =>
    request(app.getHttpServer())
      .post('/auth/' + path)
      .set('X-Forwarded-For', id)
      .send(body);
  const ageQuota = () =>
    db.registrationAttempt.updateMany({
      where: { scope: 'email:' + createHash('sha256').update(email).digest('hex') },
      data: { createdAt: new Date(Date.now() - 120000) },
    });
  beforeAll(async () => {
    const settings: Record<string, unknown> = {
      HOSTED_BETA: 'true',
      APP_EDITION: 'pro',
      JWT_SECRET: id,
      JWT_ACCESS_EXPIRATION: '15m',
      REFRESH_TOKEN_EXPIRATION_DAYS: 30,
      FRONTEND_URL: 'https://example.test',
    };
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), AuthModule],
    })
      .overrideProvider(ConfigService)
      .useValue({ get: (key: string) => settings[key] })
      .overrideProvider(TransactionalMailService)
      .useValue({ send })
      .compile();
    app = module.createNestApplication();
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
    db = app.get(PrismaService);
    await db.user.create({ data: { email: owner, role: 'admin' } });
    jest.spyOn(global, 'fetch').mockImplementation(async () => new Response('F'.repeat(35) + ':0'));
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await db.pendingRegistration.deleteMany({
      where: { email: { in: [email, 'failed-' + email, 'expired-' + email] } },
    });
    await db.user.deleteMany({ where: { email: { in: [email, owner] } } });
    await app.close();
  });
  it('creates no session until explicit verification and consumes the latest token once', async () => {
    const start = await post('register', registration).expect(202);
    expect(start.headers['set-cookie']).toBeUndefined();
    expect(start.body.verificationRequired).toBe(true);
    expect(await db.user.findUnique({ where: { email } })).toBeNull();
    const first = token();
    expect(
      (await db.pendingRegistration.findUniqueOrThrow({ where: { email } })).tokenHash,
    ).not.toBe(first);
    await post('resend-verification', { email, binding: start.body.binding }).expect(429);
    await ageQuota();
    await post('resend-verification', { email, binding: start.body.binding }).expect(202);
    const latest = token();
    expect(latest).not.toEqual(first);
    await post('verify-email', { token: first, password }).expect(400);
    await post('verify-email', { token: latest, password: 'incorrect' }).expect(400);
    const results = await Promise.all([
      post('verify-email', { token: latest, binding: start.body.binding }),
      post('verify-email', { token: latest, password }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(results.find((r) => r.status === 201)?.headers['set-cookie']).toBeDefined();
    expect(
      await db.user.findUnique({ where: { email }, include: { profile: true } }),
    ).toMatchObject({ emailVerified: true, role: 'user', profile: { name: 'Beta' } });
    await post('verify-email', { token: latest, password }).expect(400);
  });
  it('rejects compromised passwords before submitting email', async () => {
    const suffix = createHash('sha1').update(password).digest('hex').slice(5).toUpperCase();
    jest.mocked(global.fetch).mockResolvedValueOnce(new Response(suffix + ':20'));
    await post('register', { ...registration, email: 'unsafe-' + email }).expect(400);
    expect(
      await db.pendingRegistration.findUnique({ where: { email: 'unsafe-' + email } }),
    ).toBeNull();
  });
  it('rejects expired tokens', async () => {
    const address = 'expired-' + email;
    await post('register', { ...registration, email: address }).expect(202);
    await db.pendingRegistration.update({
      where: { email: address },
      data: { expiresAt: new Date(0) },
    });
    await post('verify-email', { token: token(), password }).expect(400);
    expect(await db.user.findUnique({ where: { email: address } })).toBeNull();
  });
  it('reports delivery failure without creating an account', async () => {
    send.mockResolvedValueOnce({ state: 'failed', error: 'resend HTTP 403' });
    const address = 'failed-' + email;
    const response = await post('register', { ...registration, email: address }).expect(503);
    expect(response.body.message).toContain('resend HTTP 403');
    expect(await db.pendingRegistration.findUnique({ where: { email: address } })).toBeNull();
    expect(await db.user.findUnique({ where: { email: address } })).toBeNull();
  });
});
