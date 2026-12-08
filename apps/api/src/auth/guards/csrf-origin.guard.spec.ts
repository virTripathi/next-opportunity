import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CsrfOriginGuard } from './csrf-origin.guard';

describe('CsrfOriginGuard', () => {
  let guard: CsrfOriginGuard;
  let config: { get: jest.Mock };

  const makeCtx = (opts: {
    method?: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    jwtBearerAuthenticated?: boolean;
  }) =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          method: opts.method ?? 'POST',
          headers: opts.headers ?? {},
          cookies: opts.cookies ?? {},
          _jwtBearerAuthenticated: opts.jwtBearerAuthenticated ?? false,
        }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    config = {
      get: jest.fn((key: string) => {
        if (key === 'FRONTEND_URL') return 'https://app.example.com';
        if (key === 'CORS_ORIGINS') return ['https://admin.example.com'];
        if (key === 'SWITCH_API_KEY') return 'valid-switch-secret-key-32-chars!!';
        return undefined;
      }),
    };
    guard = new CsrfOriginGuard(config as unknown as ConfigService<any, true>);
  });

  it('allows safe methods and verified non-refresh-cookie Bearer or valid x-switch-key requests', () => {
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
          headers: { authorization: 'Bearer valid-jwt', origin: 'https://evil.com' },
          cookies: { access_token: 'cookie' },
          jwtBearerAuthenticated: true,
        }),
      ),
    ).toBe(true);

    expect(
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: {
            'x-switch-key': 'valid-switch-secret-key-32-chars!!',
            origin: 'https://evil.com',
          },
          cookies: { access_token: 'cookie' },
        }),
      ),
    ).toBe(true);
  });

  it('blocks unverified Authorization headers, bogus x-switch-key, and refresh_token cookie requests from untrusted origins', () => {
    expect(() =>
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { authorization: 'Bearer garbage', origin: 'https://evil.com' },
          cookies: { refresh_token: 'rt-cookie' },
          jwtBearerAuthenticated: false,
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { 'x-switch-key': 'bogus-key', origin: 'https://evil.com' },
          cookies: { access_token: 'at-cookie' },
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      guard.canActivate(
        makeCtx({
          method: 'POST',
          headers: { authorization: 'Bearer valid-jwt', origin: 'https://evil.com' },
          cookies: { refresh_token: 'rt-cookie' },
          jwtBearerAuthenticated: true,
        }),
      ),
    ).toThrow(ForbiddenException);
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
