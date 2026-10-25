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
});
