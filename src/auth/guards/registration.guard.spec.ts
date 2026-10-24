import { ForbiddenException, ExecutionContext } from '@nestjs/common';
import { RegistrationGuard } from './registration.guard';
import { PrismaService } from '../../storage/prisma.service';
import { ConfigService } from '@nestjs/config';

describe('RegistrationGuard', () => {
  let guard: RegistrationGuard;
  let prismaMock: { user: { count: jest.Mock } };
  let configMock: { get: jest.Mock };

  beforeEach(() => {
    prismaMock = {
      user: {
        count: jest.fn(),
      },
    };
    configMock = {
      get: jest.fn(),
    };
    guard = new RegistrationGuard(
      prismaMock as unknown as PrismaService,
      configMock as unknown as ConfigService<any, true>,
    );
  });

  const mockContext = {} as ExecutionContext;

  it('should allow registration if edition is community and userCount is 0 (first setup)', async () => {
    configMock.get.mockReturnValue('community');
    prismaMock.user.count.mockResolvedValue(0);

    const result = await guard.canActivate(mockContext);
    expect(result).toBe(true);
    expect(prismaMock.user.count).toHaveBeenCalledTimes(1);
  });

  it('should throw ForbiddenException if edition is community and userCount >= 1 (lockout)', async () => {
    configMock.get.mockReturnValue('community');
    prismaMock.user.count.mockResolvedValue(1);

    await expect(guard.canActivate(mockContext)).rejects.toThrow(ForbiddenException);
    await expect(guard.canActivate(mockContext)).rejects.toThrow(
      'Registration is disabled. Next-Opportunity Community Edition is configured for a single user.',
    );
  });

  it('should allow registration if edition is pro even if userCount >= 1', async () => {
    configMock.get.mockReturnValue('pro');
    prismaMock.user.count.mockResolvedValue(150);

    const result = await guard.canActivate(mockContext);
    expect(result).toBe(true);
    expect(prismaMock.user.count).not.toHaveBeenCalled();
  });
});
