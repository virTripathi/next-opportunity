import { Test, TestingModule } from '@nestjs/testing';
import type { Request } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PrismaService } from '../storage/prisma.service';
import { ConfigService } from '@nestjs/config';
import { ThrottlerGuard } from '@nestjs/throttler';
import { RegistrationGuard } from './guards/registration.guard';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: {
    getRegistrationStatus: jest.Mock;
    register: jest.Mock;
    login: jest.Mock;
    refreshTokens: jest.Mock;
    logout: jest.Mock;
    createExtensionHandoffCode: jest.Mock;
    exchangeExtensionHandoffCode: jest.Mock;
  };

  beforeEach(async () => {
    authService = {
      getRegistrationStatus: jest.fn(),
      register: jest.fn(),
      login: jest.fn(),
      refreshTokens: jest.fn(),
      logout: jest.fn(),
      createExtensionHandoffCode: jest.fn(),
      exchangeExtensionHandoffCode: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: PrismaService, useValue: {} },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RegistrationGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AuthController>(AuthController);
  });

  describe('getStatus', () => {
    it('should return registration status from AuthService', async () => {
      const mockStatus = {
        edition: 'community' as const,
        registrationAllowed: false,
        hasAdmin: true,
        userCount: 1,
      };
      authService.getRegistrationStatus.mockResolvedValue(mockStatus);

      const result = await controller.getStatus();
      expect(result).toEqual(mockStatus);
      expect(authService.getRegistrationStatus).toHaveBeenCalledTimes(1);
    });
  });

  describe('extension handoff', () => {
    it('delegates extension handoff creation and code exchange to AuthService', async () => {
      authService.createExtensionHandoffCode.mockResolvedValue({
        code: 'c'.repeat(64),
        expiresAt: '2026-12-07T11:00:00.000Z',
      });
      const handoff = await controller.createExtensionHandoff('user-1');
      expect(handoff.code).toBe('c'.repeat(64));

      authService.exchangeExtensionHandoffCode.mockResolvedValue({
        accessToken: 'jwt',
        refreshToken: 'ref',
        user: { id: 'user-1', email: 'u@example.com', role: 'user' },
      });
      const exchanged = await controller.exchangeExtensionHandoff({ code: 'c'.repeat(64) }, {
        ip: '127.0.0.1',
        headers: {},
      } as Request);
      expect(exchanged.accessToken).toBe('jwt');
    });
  });

  describe('cookie options via ConfigService', () => {
    it('sets secure and sameSite=none cookies when ConfigService NODE_ENV is production', async () => {
      const prodModule: TestingModule = await Test.createTestingModule({
        controllers: [AuthController],
        providers: [
          { provide: AuthService, useValue: authService },
          { provide: PrismaService, useValue: {} },
          {
            provide: ConfigService,
            useValue: {
              get: jest.fn((key: string) => (key === 'NODE_ENV' ? 'production' : undefined)),
            },
          },
        ],
      })
        .overrideGuard(ThrottlerGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(RegistrationGuard)
        .useValue({ canActivate: () => true })
        .compile();

      const prodController = prodModule.get<AuthController>(AuthController);
      authService.login.mockResolvedValue({
        accessToken: 'at-prod',
        refreshToken: 'rt-prod',
        user: { id: 'u1', email: 'u@example.com', role: 'user' },
      });
      const res = { cookie: jest.fn(), clearCookie: jest.fn() } as any;

      await prodController.login(
        { email: 'u@example.com', password: 'StrongPassword1!' },
        { ip: '127.0.0.1', headers: {} } as Request,
        res,
      );

      expect(res.cookie).toHaveBeenCalledWith(
        'access_token',
        'at-prod',
        expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'none', path: '/' }),
      );
      expect(res.cookie).toHaveBeenCalledWith(
        'no_session',
        '1',
        expect.objectContaining({ httpOnly: false, secure: true, sameSite: 'none', path: '/' }),
      );

      await prodController.logout({}, { cookies: { refresh_token: 'rt-prod' } } as any, res);
      expect(res.clearCookie).toHaveBeenCalledWith(
        'no_session',
        expect.objectContaining({ httpOnly: false, path: '/' }),
      );
    });
  });
});
