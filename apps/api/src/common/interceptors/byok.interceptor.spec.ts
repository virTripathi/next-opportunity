import { BadRequestException, CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { BYOK_HEADER_NAME, encodeByokHeader } from '@runglane/shared-types';
import { RequestContext } from '../context/request-context';
import { ByokInterceptor } from './byok.interceptor';

function createHttpContext(
  headers: Record<string, string>,
  user?: { id: string },
): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => ({ headers, user }),
    }),
  } as unknown as ExecutionContext;
}

describe('ByokInterceptor', () => {
  let interceptor: ByokInterceptor;

  beforeEach(() => {
    interceptor = new ByokInterceptor();
  });

  it('attaches valid BYOK credentials during an authenticated HTTP request and clears them after completion', async () => {
    const header = encodeByokHeader({
      provider: 'openai',
      apiKey: 'sk-test-openai-key-123456',
      model: 'gpt-4o-mini',
    });

    let insideHandlerCreds: unknown;
    const next: CallHandler = {
      handle: () => {
        insideHandlerCreds = RequestContext.getByokCredentials();
        return of('ok');
      },
    };

    await RequestContext.run({ traceId: 'req-byok-1', source: 'http' }, async () => {
      const ctx = createHttpContext({ [BYOK_HEADER_NAME]: header }, { id: 'user-1' });
      const res = await lastValueFrom(interceptor.intercept(ctx, next));
      expect(res).toBe('ok');
      expect(insideHandlerCreds).toEqual({
        provider: 'openai',
        apiKey: 'sk-test-openai-key-123456',
        model: 'gpt-4o-mini',
      });
      expect(RequestContext.getByokCredentials()).toBeUndefined();
    });
  });

  it('ignores BYOK header when request is unauthenticated', async () => {
    const header = encodeByokHeader({
      provider: 'gemini',
      apiKey: 'AIzaTestKey1234567890',
    });

    let insideHandlerCreds: unknown = 'unset';
    const next: CallHandler = {
      handle: () => {
        insideHandlerCreds = RequestContext.getByokCredentials();
        return of('ok');
      },
    };

    await RequestContext.run({ traceId: 'req-byok-2', source: 'http' }, async () => {
      const ctx = createHttpContext({ [BYOK_HEADER_NAME]: header }, undefined);
      await lastValueFrom(interceptor.intercept(ctx, next));
      expect(insideHandlerCreds).toBeUndefined();
    });
  });

  it('rejects malformed BYOK headers without echoing raw header values', async () => {
    const next: CallHandler = { handle: () => of('ok') };
    await RequestContext.run({ traceId: 'req-byok-3', source: 'http' }, async () => {
      const ctx = createHttpContext({ [BYOK_HEADER_NAME]: 'not-valid-base64-json' }, { id: 'u1' });
      expect(() => interceptor.intercept(ctx, next)).toThrow(BadRequestException);
    });
  });
});
