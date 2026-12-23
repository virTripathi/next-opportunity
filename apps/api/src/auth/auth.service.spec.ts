import { BetaRegistrationService } from './beta-registration.service';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from './auth.service';
import { PrismaService } from '../storage/prisma.service';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException, ConflictException, ForbiddenException } from '@nestjs/common';
import * as argon2 from 'argon2';

describe('AuthService', () => {
  let service: AuthService;
  const beta = { enabled: false, hasAdmin: jest.fn() };
  let prisma: {
    $transaction: jest.Mock;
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
    extensionHandoffCode: {
      deleteMany: jest.Mock;
      create: jest.Mock;
      updateMany: jest.Mock;
      findUnique: jest.Mock;
    };
  };
  let jwtService: {
    sign: jest.Mock;
  };
  let configService: {
    get: jest.Mock;
  };

  beforeEach(async () => {
    beta.enabled = false;
    prisma = {
      $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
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
      extensionHandoffCode: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        create: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUnique: jest.fn(),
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
        { provide: BetaRegistrationService, useValue: beta },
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
    it('blocks initial admin creation on hosted Pro even when the database is empty', async () => {
      beta.enabled = true;
      beta.hasAdmin.mockResolvedValue(false);
      configService.get.mockReturnValue('pro');
      expect(await service.getRegistrationStatus()).toMatchObject({
        hostedBeta: true,
        registrationAllowed: false,
        hasAdmin: false,
      });
      await expect(
        service.register({
          name: 'Owner',
          email: 'owner@example.test',
          password: 'a long test phrase',
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });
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

    it('rejects refreshTokens if the account is disabled (isActive=false)', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-active',
        userId: 'user-disabled',
        familyId: 'family-xyz',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 100000),
        user: { id: 'user-disabled', email: 'disabled@example.com', role: 'user', isActive: false },
      });

      await expect(service.refreshTokens('valid-token-disabled-user')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('returns authenticated user metadata alongside rotated tokens from refreshTokens', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-active',
        userId: 'user-1',
        familyId: 'family-abc',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 100000),
        user: {
          id: 'user-1',
          email: 'ada@example.com',
          role: 'user',
          isActive: true,
          profile: { name: 'Ada Lovelace' },
        },
      });
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 1 });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.refreshTokens('valid-refresh-token');

      expect(result.accessToken).toBe('mock-jwt-token');
      expect((result as any).user).toEqual({
        id: 'user-1',
        email: 'ada@example.com',
        role: 'user',
        name: 'Ada Lovelace',
      });
    });

    it('rotates refresh token atomically with updateMany and avoids family revocation on lost concurrent race', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-race',
        userId: 'user-1',
        familyId: 'family-race',
        isRevoked: false,
        expiresAt: new Date(Date.now() + 100000),
        user: {
          id: 'user-1',
          email: 'ada@example.com',
          role: 'user',
          isActive: true,
          profile: { name: 'Ada Lovelace' },
        },
      });
      // Simulate concurrent winner already flipping isRevoked: true before this request's atomic updateMany
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.refreshTokens('racing-token')).rejects.toThrow(UnauthorizedException);
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'token-race', isRevoked: false },
        data: { isRevoked: true },
      });
      expect(prisma.refreshToken.create).not.toHaveBeenCalled();
    });
  });

  describe('Security checks on register and login', () => {
    it('executes register count+create inside a Serializable transaction', async () => {
      prisma.user.count.mockResolvedValue(0);
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-1',
        email: 'tx@example.com',
        role: 'admin',
        profile: { name: 'Tx User' },
      });
      prisma.refreshToken.create.mockResolvedValue({});

      await service.register({ email: 'tx@example.com', password: 'Password123', name: 'Tx User' });

      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
        isolationLevel: 'Serializable',
      });
    });

    it('rejects login when user.isActive is false', async () => {
      const passwordHash = await argon2.hash('Password123');
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-disabled',
        email: 'disabled@example.com',
        passwordHash,
        isActive: false,
        failedLoginCount: 0,
        lockedUntil: null,
      });

      await expect(
        service.login({ email: 'disabled@example.com', password: 'Password123' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Extension Handoff Code', () => {
    it('stores hashed single-use code with 60s expiry and returns raw code', async () => {
      const res = await service.createExtensionHandoffCode('user-1');

      expect(res.code).toHaveLength(64);
      expect(new Date(res.expiresAt).getTime()).toBeGreaterThan(Date.now());
      expect(prisma.extensionHandoffCode.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.extensionHandoffCode.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-1',
          codeHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          expiresAt: expect.any(Date),
        }),
      });
      const storedHash = prisma.extensionHandoffCode.create.mock.calls[0][0].data.codeHash;
      expect(storedHash).not.toBe(res.code);
    });

    it('atomically exchanges valid unused code for a token pair', async () => {
      prisma.extensionHandoffCode.updateMany.mockResolvedValue({ count: 1 });
      prisma.extensionHandoffCode.findUnique.mockResolvedValue({
        id: 'code-1',
        userId: 'user-1',
        user: {
          id: 'user-1',
          email: 'user@example.com',
          role: 'user',
          isActive: true,
          profile: { name: 'Candidate' },
        },
      });
      prisma.refreshToken.create.mockResolvedValue({});

      const result = await service.exchangeExtensionHandoffCode('a'.repeat(64));
      expect(result.accessToken).toBe('mock-jwt-token');
      expect(result.refreshToken).toBeDefined();
      expect(result.user.email).toBe('user@example.com');
    });

    it('rejects replayed or expired handoff codes', async () => {
      prisma.extensionHandoffCode.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.exchangeExtensionHandoffCode('a'.repeat(64))).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('logout', () => {
    it('revokes the entire refresh token family on logout', async () => {
      prisma.refreshToken.findUnique.mockResolvedValue({
        id: 'token-1',
        familyId: 'family-logout-1',
      });
      prisma.refreshToken.updateMany.mockResolvedValue({ count: 2 });

      await service.logout('raw-refresh-token');

      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { familyId: 'family-logout-1', isRevoked: false },
        data: { isRevoked: true },
      });
    });
  });
});
