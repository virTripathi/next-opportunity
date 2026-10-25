import { Test, TestingModule } from '@nestjs/testing';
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
  };

  beforeEach(async () => {
    authService = {
      getRegistrationStatus: jest.fn(),
      register: jest.fn(),
      login: jest.fn(),
      refreshTokens: jest.fn(),
      logout: jest.fn(),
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
});
