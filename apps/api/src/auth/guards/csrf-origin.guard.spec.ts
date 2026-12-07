import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { CsrfOriginGuard } from './csrf-origin.guard';

describe('CsrfOriginGuard', () => {
  let guard: CsrfOriginGuard;
  let config: { get: jest.Mock };
  let reflector: { getAllAndOverride: jest.Mock };

  const makeCtx = (opts: {
    method?: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
  }) =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          method: opts.method ?? 'POST',
          headers: opts.headers ?? {},
          cookies: opts.cookies ?? {},
        }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    config = {
      get: jest.fn((key: string) => {
        if (key === 'FRONTEND_URL') return 'https://app.example.com';
        if (key === 'CORS_ORIGINS') return ['https://admin.example.com'];
        return undefined;
      }),
    };
    reflector = { getAllAndOverride: jest.fn().mockReturnValue(false) };
    guard = new CsrfOriginGuard(
      config as unknown as ConfigService<any, true>,
      reflector as unknown as Reflector,
    );
  });

  it('allows safe methods and explicit Authorization Bearer requests', () => {
    expect(
      guard.canActivate(
        makeCtx({
          method: 'GET',
          headers: { origin: 'https://evil.com' },
          cookies: { access_token: 'cookie' },
        }),
      ),
    ).toBe(true);

    expect(
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { authorization: 'Bearer jwt', origin: 'https://evil.com' },
          cookies: { access_token: 'cookie' },
        }),
      ),
    ).toBe(true);
  });

  it('blocks cross-site cookie-authenticated POST without allowed Origin', () => {
    expect(() =>
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { origin: 'https://evil.com' },
          cookies: { access_token: 'cookie' },
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { 'sec-fetch-site': 'cross-site' },
          cookies: { refresh_token: 'cookie' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('allows cookie-authenticated POST from configured trusted origin', () => {
    expect(
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { origin: 'https://app.example.com', 'sec-fetch-site': 'same-site' },
          cookies: { refresh_token: 'cookie' },
        }),
      ),
    ).toBe(true);

    expect(
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { origin: 'https://app.example.com', 'sec-fetch-site': 'cross-site' },
          cookies: { refresh_token: 'cookie' },
        }),
      ),
    ).toBe(true);
  });

  it('blocks cross-site cookie-authenticated POST when only Referer is sent without Origin', () => {
    expect(() =>
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: {
            referer: 'https://app.example.com/radar',
            'sec-fetch-site': 'cross-site',
          },
          cookies: { refresh_token: 'cookie' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('allows arbitrary loopback ports in non-production and rejects unconfigured localhost ports in production', () => {
    expect(
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { origin: 'http://localhost:15173' },
          cookies: { refresh_token: 'cookie' },
        }),
      ),
    ).toBe(true);

    config.get.mockImplementation((key: string) => {
      if (key === 'NODE_ENV') return 'production';
      if (key === 'FRONTEND_URL') return 'https://app.example.com';
      if (key === 'EXTENSION_ALLOWED_IDS') return ['bdkbkphbladciffajpifhehagajcglpi'];
      return undefined;
    });

    expect(() =>
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { origin: 'http://localhost:15173' },
          cookies: { refresh_token: 'cookie' },
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { origin: 'chrome-extension://bdkbkphbladciffajpifhehagajcglpi' },
          cookies: { refresh_token: 'cookie' },
        }),
      ),
    ).toBe(true);

    expect(() =>
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { origin: 'chrome-extension://evilotherextensionid' },
          cookies: { refresh_token: 'cookie' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});
