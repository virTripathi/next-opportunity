import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { PrismaService } from '../storage/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException, ConflictException, ForbiddenException } from '@nestjs/common';
import * as argon2 from 'argon2';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      count: jest.Mock;
    };
    refreshToken: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
  };
  let jwtService: {
    sign: jest.Mock;
  };
  let configService: {
    get: jest.Mock;
  };

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
      },
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mock-jwt-token'),
    };

    configService = {
      get: jest.fn().mockImplementation((key: string) => {
        if (key === 'REFRESH_TOKEN_EXPIRATION_DAYS') return 30;
        if (key === 'APP_EDITION') return 'community';
        return 'test-secret';
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwtService },
        {
          provide: ConfigService,
          useValue: configService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('getRegistrationStatus', () => {
    it('should return registrationAllowed=true in community edition when userCount is 0', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'APP_EDITION' ? 'community' : 30,
      );
      prisma.user.count.mockResolvedValue(0);

      const status = await service.getRegistrationStatus();
      expect(status).toEqual({
        edition: 'community',
        registrationAllowed: true,
        hasAdmin: false,
        userCount: 0,
      });
    });

    it('should return registrationAllowed=false in community edition when userCount >= 1', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'APP_EDITION' ? 'community' : 30,
      );
      prisma.user.count.mockResolvedValue(1);

      const status = await service.getRegistrationStatus();
      expect(status).toEqual({
        edition: 'community',
        registrationAllowed: false,
        hasAdmin: true,
        userCount: 1,
      });
    });

    it('should return registrationAllowed=true in pro edition even when userCount >= 1', async () => {
      configService.get.mockImplementation((key: string) => (key === 'APP_EDITION' ? 'pro' : 30));
      prisma.user.count.mockResolvedValue(10);

      const status = await service.getRegistrationStatus();
      expect(status).toEqual({
        edition: 'pro',
        registrationAllowed: true,
        hasAdmin: true,
        userCount: 10,
      });
    });
  });

  describe('register', () => {
    it('should register a new user in community edition when userCount is 0', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'APP_EDITION' ? 'community' : 30,
      );
      prisma.user.count.mockResolvedValue(0);
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        role: 'user',
        profile: { name: 'Test User' },
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.register({
        email: 'test@example.com',
        password: 'Password123',
        name: 'Test User',
      });

      expect(result.accessToken).toBe('mock-jwt-token');
      expect(result.user.email).toBe('test@example.com');
      expect(prisma.user.create).toHaveBeenCalled();
    });

    it('should throw ForbiddenException if userCount >= 1 in community edition', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'APP_EDITION' ? 'community' : 30,
      );
      prisma.user.count.mockResolvedValue(1);

      await expect(
        service.register({
          email: 'another@example.com',
          password: 'Password123',
          name: 'Another User',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow multiple registrations if edition is pro', async () => {
      configService.get.mockImplementation((key: string) => (key === 'APP_EDITION' ? 'pro' : 30));
      prisma.user.count.mockResolvedValue(5);
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-2',
        email: 'pro-user@example.com',
        role: 'user',
        profile: { name: 'Pro User' },
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.register({
        email: 'pro-user@example.com',
        password: 'Password123',
        name: 'Pro User',
      });

      expect(result.accessToken).toBe('mock-jwt-token');
      expect(prisma.user.create).toHaveBeenCalled();
    });

    it('should throw ConflictException if email is taken', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'APP_EDITION' ? 'community' : 30,
      );
      prisma.user.count.mockResolvedValue(0);
      prisma.user.findUnique.mockResolvedValue({ id: 'existing-id' });

      await expect(
        service.register({
          email: 'test@example.com',
          password: 'Password123',
          name: 'Test User',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('should successfully log in with valid credentials', async () => {
      const passwordHash = await argon2.hash('Password123');
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        passwordHash,
        role: 'user',
        failedLoginCount: 0,
        lockedUntil: null,
        profile: { name: 'Test User' },
      });
      prisma.user.update.mockResolvedValue({});
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.login({
        email: 'test@example.com',
        password: 'Password123',
      });

      expect(result.accessToken).toBe('mock-jwt-token');
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({ failedLoginCount: 0 }),
        }),
      );
    });

    it('should fail login on invalid password and increment failed attempts', async () => {
      const passwordHash = await argon2.hash('CorrectPassword123');
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        passwordHash,
        failedLoginCount: 1,
        lockedUntil: null,
      });
      prisma.user.update.mockResolvedValue({});

      await expect(
        service.login({
          email: 'test@example.com',
          password: 'WrongPassword',
        }),
      ).rejects.toThrow(UnauthorizedException);

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-1' },
          data: expect.objectContaining({ failedLoginCount: 2 }),
        }),
      );
    });
  });

  describe('refreshTokens (Reuse Detection)', () => {
    it('should detect reuse of a revoked token and revoke entire token family', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-revoked',
        userId: 'user-1',
        familyId: 'family-abc',
        isRevoked: true,
        expiresAt: new Date(Date.now() + 100000),
        user: { id: 'user-1', email: 'test@example.com', role: 'user' },
      });

      await expect(service.refreshTokens('some-reused-token')).rejects.toThrow(
        UnauthorizedException,
      );

      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { familyId: 'family-abc' },
        data: { isRevoked: true },
      });
    });
  });
});
