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

  it('prefers Authorization Bearer over mismatched x-extension-key and flags _jwtBearerAuthenticated only on protected Bearer auth', async () => {
    const parentSpy = jest.spyOn(AuthGuard('jwt').prototype, 'canActivate').mockResolvedValue(true);
    const { context, req } = makeContext({
      authorization: 'Bearer valid-jwt-token',
      'x-extension-key': 'dev-extension-key-32chars-min-security!',
    });

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
    expect(req._jwtBearerAuthenticated).toBe(true);
    expect(parentSpy).toHaveBeenCalledTimes(1);
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();

    // Public route with malformed Bearer must NOT flag _jwtBearerAuthenticated
    reflectorMock.getAllAndOverride.mockImplementation((key: string) => key === 'isPublic');
    parentSpy.mockRejectedValueOnce(new UnauthorizedException('bad jwt'));
    const pub = makeContext({ authorization: 'Bearer garbage' });
    expect(await guard.canActivate(pub.context)).toBe(true);
    expect(pub.req._jwtBearerAuthenticated).toBeUndefined();
  });

  it('blocks keyless x-extension-key impersonation in pro edition', async () => {
    const { context } = makeContext({
      'x-extension-key': 'prod-extension-key-32-chars-minimum!',
    });

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });

  it('allows valid x-extension-key fallback only to active user in community edition', async () => {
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
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    expect(req.user).toEqual({ id: 'user-1', email: 'admin@example.com', role: 'admin' });

    prismaMock.user.findFirst.mockResolvedValueOnce(null);
    await expect(
      guard.canActivate(
        makeContext({ 'x-extension-key': 'prod-extension-key-32-chars-minimum!' }).context,
      ),
    ).rejects.toThrow(UnauthorizedException);
  });
});
