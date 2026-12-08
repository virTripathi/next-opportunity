import { ExecutionContext, CallHandler } from '@nestjs/common';
import { of, throwError } from 'rxjs';
import { LoggingInterceptor } from './logging.interceptor';

describe('LoggingInterceptor', () => {
  let interceptor: LoggingInterceptor;

  beforeEach(() => {
    interceptor = new LoggingInterceptor();
  });

  function createMockContext(req: Record<string, unknown>, res: Record<string, unknown> = {}) {
    return {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          originalUrl: '/auth/login',
          url: '/auth/login',
          ...req,
        }),
        getResponse: () => ({
          statusCode: 200,
          ...res,
        }),
      }),
    } as unknown as ExecutionContext;
  }

  it('should log incoming request and redact passwords from request body', (done) => {
    const logSpy = jest.spyOn(
      (interceptor as unknown as { logger: { log: jest.Mock } }).logger,
      'log',
    );

    const mockReq = {
      method: 'POST',
      originalUrl: '/auth/login',
      query: { redirect: '/dashboard' },
      body: {
        email: 'test@example.com',
        password: 'SuperSecretPassword123!',
      },
    };

    const mockHandler: CallHandler = {
      handle: () => of({ success: true }),
    };

    const context = createMockContext(mockReq);

    interceptor.intercept(context, mockHandler).subscribe({
      next: () => {
        expect(logSpy).toHaveBeenCalled();
        const firstCallArg = logSpy.mock.calls[0][0];

        expect(firstCallArg).toContain('--> [POST /auth/login] received');
        expect(firstCallArg).toContain('Query: {"redirect":"/dashboard"}');
        expect(firstCallArg).toContain('"password":"[REDACTED]"');
        expect(firstCallArg).not.toContain('SuperSecretPassword123!');
        done();
      },
    });
  });

  it('should safely summarize file uploads in multipart requests', (done) => {
    const logSpy = jest.spyOn(
      (interceptor as unknown as { logger: { log: jest.Mock } }).logger,
      'log',
    );

    const mockReq = {
      method: 'POST',
      originalUrl: '/documents/upload',
      file: {
        originalname: 'my-resume.pdf',
        size: 204800,
        mimetype: 'application/pdf',
      },
      body: {
        title: 'Senior Resume',
        type: 'cv',
      },
    };

    const mockHandler: CallHandler = {
      handle: () => of({ id: 'doc-1' }),
    };

    const context = createMockContext(mockReq);

    interceptor.intercept(context, mockHandler).subscribe({
      next: () => {
        const firstCallArg = logSpy.mock.calls[0][0];
        expect(firstCallArg).toContain('File: [my-resume.pdf, 204800 bytes, application/pdf]');
        expect(firstCallArg).toContain('"title":"Senior Resume"');
        done();
      },
    });
  });

  it('should log error when request fails', (done) => {
    const errorSpy = jest.spyOn(
      (interceptor as unknown as { logger: { error: jest.Mock } }).logger,
      'error',
    );

    const mockReq = {
      method: 'GET',
      originalUrl: '/jobs/unknown-id',
    };

    const mockHandler: CallHandler = {
      handle: () => throwError(() => new Error('Job not found')),
    };

    const context = createMockContext(mockReq);

    interceptor.intercept(context, mockHandler).subscribe({
      error: () => {
        expect(errorSpy).toHaveBeenCalled();
        const callArg = errorSpy.mock.calls[0][0];
        expect(callArg).toContain('<-- [GET /jobs/unknown-id] 500');
        expect(callArg).toContain('Job not found');
        done();
      },
    });
  });

  it('redacts OAuth callback query code/state in URL and masks PII / code fields in request bodies', (done) => {
    const logSpy = jest.spyOn(
      (interceptor as unknown as { logger: { log: jest.Mock } }).logger,
      'log',
    );

    const mockReq = {
      method: 'POST',
      originalUrl: '/documents/google/callback?code=oauth-secret-code&state=state-secret-token',
      query: { code: 'oauth-secret-code', state: 'state-secret-token', keep: 'visible' },
      body: {
        code: 'handoff-secret',
        email: 'pii@example.com',
        mobilePhone: '+1-555-0100',
        addressLine1: '123 Private St',
        content: 'Confidential resume body',
      },
    };

    const mockHandler: CallHandler = {
      handle: () => of({ success: true }),
    };

    interceptor.intercept(createMockContext(mockReq), mockHandler).subscribe({
      next: () => {
        const logged = logSpy.mock.calls.map((c) => c[0]).join('\n');
        expect(logged).not.toContain('oauth-secret-code');
        expect(logged).not.toContain('state-secret-token');
        expect(logged).not.toContain('handoff-secret');
        expect(logged).not.toContain('pii@example.com');
        expect(logged).not.toContain('+1-555-0100');
        expect(logged).not.toContain('123 Private St');
        expect(logged).not.toContain('Confidential resume body');
        expect(logged).toContain('keep');
        done();
      },
    });
  });
});
