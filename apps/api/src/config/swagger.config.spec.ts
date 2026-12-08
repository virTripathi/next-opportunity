import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createSwaggerAccessMiddleware, setupSwagger } from './swagger.config';

describe('createSwaggerAccessMiddleware', () => {
  const createRes = () => {
    const res: any = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      body: undefined,
      setHeader: jest.fn((k: string, v: string) => {
        res.headers[k] = v;
      }),
      status: jest.fn((code: number) => {
        res.statusCode = code;
        return res;
      }),
      json: jest.fn((payload: unknown) => {
        res.body = payload;
        return res;
      }),
    };
    return res;
  };

  it('allows loopback requests without accessKey in development, but blocks non-loopback requests', () => {
    const mw = createSwaggerAccessMiddleware({ nodeEnv: 'development' });
    const nextLocal = jest.fn();
    mw(
      { headers: {}, ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } } as any,
      createRes(),
      nextLocal,
    );
    expect(nextLocal).toHaveBeenCalledTimes(1);

    const nextRemote = jest.fn();
    const resRemote = createRes();
    mw(
      { headers: {}, ip: '172.18.0.1', socket: { remoteAddress: '172.18.0.1' } } as any,
      resRemote,
      nextRemote,
    );
    expect(nextRemote).not.toHaveBeenCalled();
    expect(resRemote.statusCode).toBe(401);
  });

  it('blocks unauthenticated requests when DOCS_ACCESS_KEY is configured and returns 401 with Basic challenge', () => {
    const mw = createSwaggerAccessMiddleware({
      nodeEnv: 'production',
      accessKey: 'super-secret-docs-key-16',
    });
    const next = jest.fn();
    const res = createRes();

    mw({ headers: {}, ip: '10.0.0.5', socket: { remoteAddress: '10.0.0.5' } } as any, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.headers['WWW-Authenticate']).toContain('Basic');
  });

  it('allows requests carrying matching x-docs-key or Basic auth password', () => {
    const mw = createSwaggerAccessMiddleware({
      nodeEnv: 'production',
      accessKey: 'super-secret-docs-key-16',
    });

    const nextHeader = jest.fn();
    mw({ headers: { 'x-docs-key': 'super-secret-docs-key-16' } } as any, createRes(), nextHeader);
    expect(nextHeader).toHaveBeenCalledTimes(1);

    const nextBasic = jest.fn();
    const encoded = Buffer.from('docs:super-secret-docs-key-16').toString('base64');
    mw({ headers: { authorization: `Basic ${encoded}` } } as any, createRes(), nextBasic);
    expect(nextBasic).toHaveBeenCalledTimes(1);
  });

  it('guards /docs, /api/docs, /docs-json, /api/docs-json, /docs-yaml, and /api/docs-yaml in setupSwagger', async () => {
    @Controller('ping')
    class PingController {
      @Get()
      ping() {
        return { ok: true };
      }
    }

    const moduleRef = await Test.createTestingModule({
      controllers: [PingController],
    }).compile();

    const app = moduleRef.createNestApplication();
    setupSwagger(app, {
      nodeEnv: 'production',
      accessKey: 'super-secret-docs-key-16',
    });
    await app.init();

    try {
      for (const route of [
        '/docs',
        '/api/docs',
        '/docs-json',
        '/api/docs-json',
        '/docs-yaml',
        '/api/docs-yaml',
        '/swagger.json',
      ]) {
        await request(app.getHttpServer()).get(route).expect(401);
        await request(app.getHttpServer())
          .get(route)
          .set('x-docs-key', 'super-secret-docs-key-16')
          .expect(200);
      }
    } finally {
      await app.close();
    }
  });
});
