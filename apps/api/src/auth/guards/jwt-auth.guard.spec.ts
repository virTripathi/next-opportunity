import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PrismaService } from '../../storage/prisma.service';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let reflectorMock: { getAllAndOverride: jest.Mock };
  let configMock: { get: jest.Mock };
  let prismaMock: { user: { findFirst: jest.Mock } };

  const makeContext = (headers: Record<string, string> = {}) => {
    const req: Record<string, unknown> = { headers };
    return {
      req,
      context: {
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => req }),
      } as unknown as ExecutionContext,
    };
  };

  beforeEach(() => {
    reflectorMock = { getAllAndOverride: jest.fn().mockReturnValue(false) };
    configMock = {
      get: jest.fn((key: string) => {
        if (key === 'EXTENSION_API_KEY') return 'prod-extension-key-32-chars-minimum!';
        if (key === 'APP_EDITION') return 'pro';
        return undefined;
      }),
    };
    prismaMock = {
      user: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'user-1', email: 'admin@example.com', role: 'admin' }),
      },
    };
    guard = new JwtAuthGuard(
      reflectorMock as unknown as Reflector,
      configMock as unknown as ConfigService<Record<string, unknown>, true>,
      prismaMock as unknown as PrismaService,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('prefers Authorization Bearer over mismatched x-extension-key', async () => {
    const parentSpy = jest.spyOn(AuthGuard('jwt').prototype, 'canActivate').mockResolvedValue(true);
    const { context } = makeContext({
      authorization: 'Bearer valid-jwt-token',
      'x-extension-key': 'dev-extension-key-32chars-min-security!',
    });

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
    expect(parentSpy).toHaveBeenCalledTimes(1);
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });

  it('blocks keyless x-extension-key impersonation in pro edition', async () => {
    const { context } = makeContext({
      'x-extension-key': 'prod-extension-key-32-chars-minimum!',
    });

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });

  it('allows valid x-extension-key fallback to primary user in community edition', async () => {
    configMock.get.mockImplementation((key: string) => {
      if (key === 'EXTENSION_API_KEY') return 'prod-extension-key-32-chars-minimum!';
      if (key === 'APP_EDITION') return 'community';
      return undefined;
    });
    const { context, req } = makeContext({
      'x-extension-key': 'prod-extension-key-32-chars-minimum!',
    });

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
    expect(req.user).toEqual({ id: 'user-1', email: 'admin@example.com', role: 'admin' });
  });
});
