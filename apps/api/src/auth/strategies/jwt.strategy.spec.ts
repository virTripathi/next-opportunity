import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { JwtStrategy, cookieOrHeaderExtractor } from './jwt.strategy';
import { PrismaService } from '../../storage/prisma.service';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let prisma: { user: { findUnique: jest.Mock } };

  beforeEach(() => {
    const configService = {
      get: jest.fn().mockReturnValue('test-jwt-secret-min-32-chars-long-key!'),
    } as unknown as ConfigService<any, true>;
    prisma = {
      user: { findUnique: jest.fn() },
    };
    strategy = new JwtStrategy(configService, prisma as unknown as PrismaService);
  });

  it('prefers explicit Authorization Bearer token over access_token cookie', () => {
    const req = {
      headers: { authorization: 'Bearer explicit-bearer-jwt' },
      cookies: { access_token: 'cookie-jwt' },
    } as unknown as Request;

    expect(cookieOrHeaderExtractor(req)).toBe('explicit-bearer-jwt');
  });

  it('falls back to access_token cookie when Authorization header is absent', () => {
    const req = {
      headers: {},
      cookies: { access_token: 'cookie-jwt' },
    } as unknown as Request;

    expect(cookieOrHeaderExtractor(req)).toBe('cookie-jwt');
  });

  it('rejects inactive or missing user in validate()', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      role: 'user',
      isActive: false,
    });

    await expect(
      strategy.validate({ sub: 'u1', email: 'u1@example.com', role: 'user' }),
    ).rejects.toThrow(UnauthorizedException);

    prisma.user.findUnique.mockResolvedValue(null);
    await expect(
      strategy.validate({ sub: 'u1', email: 'u1@example.com', role: 'user' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('returns active user identity in validate()', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      role: 'user',
      isActive: true,
    });

    await expect(
      strategy.validate({ sub: 'u1', email: 'u1@example.com', role: 'user' }),
    ).resolves.toEqual({
      id: 'u1',
      email: 'u1@example.com',
      role: 'user',
    });
  });
});
