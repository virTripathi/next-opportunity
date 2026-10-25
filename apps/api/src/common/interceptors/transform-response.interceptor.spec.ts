import { CallHandler, ExecutionContext, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of, lastValueFrom } from 'rxjs';
import { TransformResponseInterceptor } from './transform-response.interceptor';
import { RequestContext } from '../context/request-context';
import { BYPASS_RESPONSE_ENVELOPE_KEY } from '../decorators/response.decorator';
import { ApiSuccessResponse } from '@next-opportunity/shared-types';

describe('TransformResponseInterceptor', () => {
  let interceptor: TransformResponseInterceptor;
  let reflector: Reflector;

  const mockResponse = {
    statusCode: HttpStatus.OK,
  };

  class MockController {}
  function mockHandler() {}

  const createMockContext = (options?: {
    statusCode?: number;
    bypassed?: boolean;
    type?: string;
  }): ExecutionContext => {
    mockResponse.statusCode = options?.statusCode ?? HttpStatus.OK;

    return {
      getType: () => (options?.type !== undefined ? options.type : 'http'),
      getClass: () => MockController,
      getHandler: () => mockHandler,
      switchToHttp: () => ({
        getResponse: () => mockResponse,
        getRequest: () => ({}),
      }),
    } as unknown as ExecutionContext;
  };

  const createCallHandler = (data: unknown): CallHandler => ({
    handle: () => of(data),
  });

  beforeEach(() => {
    reflector = new Reflector();
    interceptor = new TransformResponseInterceptor(reflector);
  });

  it('should wrap a standard object into the ApiSuccessResponse envelope', async () => {
    const context = createMockContext();
    const handler = createCallHandler({ id: 'user-123', name: 'Alice' });

    let result: unknown;
    await RequestContext.run('req-trace-abc', async () => {
      result = await lastValueFrom(interceptor.intercept(context, handler));
    });

    expect(result).toMatchObject({
      success: true,
      statusCode: 200,
      traceId: 'req-trace-abc',
      data: { id: 'user-123', name: 'Alice' },
    });
    expect((result as ApiSuccessResponse).timestamp).toBeDefined();
  });

  it('should wrap top-level arrays into envelope.data to eliminate root array anti-pattern', async () => {
    const context = createMockContext();
    const jobs = [{ id: 'job-1' }, { id: 'job-2' }];
    const handler = createCallHandler(jobs);

    const result = (await lastValueFrom(
      interceptor.intercept(context, handler),
    )) as ApiSuccessResponse<unknown[]>;

    expect(result.success).toBe(true);
    expect(result.statusCode).toBe(200);
    expect(Array.isArray(result.data)).toBe(true);
    expect(result.data).toHaveLength(2);
  });

  it('should not wrap when HTTP status is 204 No Content per RFC 9110', async () => {
    const context = createMockContext({ statusCode: HttpStatus.NO_CONTENT });
    const handler = createCallHandler(undefined);

    const result = await lastValueFrom(interceptor.intercept(context, handler));

    expect(result).toBeUndefined();
  });

  it('should unpack single message object into envelope.message and data: null', async () => {
    const context = createMockContext();
    const handler = createCallHandler({ message: 'Logged out successfully' });

    const result = (await lastValueFrom(
      interceptor.intercept(context, handler),
    )) as ApiSuccessResponse;

    expect(result.success).toBe(true);
    expect(result.data).toBeNull();
    expect(result.message).toBe('Logged out successfully');
  });

  it('should unwrap data and meta from structured return objects', async () => {
    const context = createMockContext();
    const payload = {
      data: [{ id: 1 }],
      meta: { total: 100, limit: 10, offset: 0 },
      message: 'Items retrieved',
    };
    const handler = createCallHandler(payload);

    const result = (await lastValueFrom(
      interceptor.intercept(context, handler),
    )) as ApiSuccessResponse;

    expect(result.success).toBe(true);
    expect(result.data).toEqual([{ id: 1 }]);
    expect(result.meta).toEqual({ total: 100, limit: 10, offset: 0 });
    expect(result.message).toBe('Items retrieved');
  });

  it('should bypass wrapping when endpoint has BypassResponseEnvelope decorator', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
      if (key === BYPASS_RESPONSE_ENVELOPE_KEY) return true;
      return undefined;
    });

    const context = createMockContext();
    const rawPayload = { status: 'ok', info: { database: { status: 'up' } } };
    const handler = createCallHandler(rawPayload);

    const result = await lastValueFrom(interceptor.intercept(context, handler));

    expect(result).toEqual(rawPayload);
  });

  it('should avoid double-wrapping if payload is already in ApiResponse format', async () => {
    const context = createMockContext();
    const alreadyWrapped: ApiSuccessResponse<string> = {
      success: true,
      statusCode: 200,
      traceId: 'pre-wrapped',
      timestamp: new Date().toISOString(),
      data: 'already wrapped',
    };
    const handler = createCallHandler(alreadyWrapped);

    const result = await lastValueFrom(interceptor.intercept(context, handler));

    expect(result).toBe(alreadyWrapped);
  });
});
