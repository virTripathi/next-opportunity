import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtAuthGuard } from './jwt-auth.guard';
import { StrictJwtAuthGuard } from './strict-jwt-auth.guard';
import { REQUIRE_STRICT_JWT_KEY } from '../decorators/auth.decorators';
import { JobsController } from '../../jobs/jobs.controller';
import { SearchController } from '../../search/search.controller';

describe('Autofill Auth Hardening (JwtAuthGuard & StrictJwtAuthGuard)', () => {
  it('JwtAuthGuard skips x-extension-key auto-login fallback when @RequireStrictJwt is set', async () => {
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => key === REQUIRE_STRICT_JWT_KEY),
    } as unknown as Reflector;

    const configService = {
      get: jest.fn(() => 'dev-extension-key-32chars-min-security!'),
    } as unknown as ConfigService<any, true>;

    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 'local-1', email: 'local@dev', role: 'user' }),
      },
    } as any;

    const guard = new JwtAuthGuard(reflector, configService, prisma);
    const superCanActivate = jest
      .spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype), 'canActivate')
      .mockRejectedValue(new UnauthorizedException('No bearer token'));

    const mockContext = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { 'x-extension-key': 'dev-extension-key-32chars-min-security!' },
        }),
      }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(mockContext)).rejects.toThrow(UnauthorizedException);
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(superCanActivate).toHaveBeenCalled();
    superCanActivate.mockRestore();
  });

  it('StrictJwtAuthGuard throws UnauthorizedException when user is absent', () => {
    const strictGuard = new StrictJwtAuthGuard();
    expect(() => strictGuard.handleRequest(null, null)).toThrow(UnauthorizedException);
  });

  it('enforces @RequireStrictJwt() on JobsController and SearchController', () => {
    const reflector = new Reflector();
    expect(reflector.get<boolean>(REQUIRE_STRICT_JWT_KEY, JobsController)).toBe(true);
    expect(reflector.get<boolean>(REQUIRE_STRICT_JWT_KEY, SearchController)).toBe(true);
  });
});
