import { ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ResourceOwnershipGuard } from './resource-ownership.guard';
import { PrismaService } from '../../storage/prisma.service';

describe('ResourceOwnershipGuard', () => {
  let guard: ResourceOwnershipGuard;
  let reflector: { getAllAndOverride: jest.Mock };
  let prisma: {
    userDocument: { findUnique: jest.Mock };
    userExperience: { findUnique: jest.Mock };
    searchPreferences: { findUnique: jest.Mock };
    outreachTarget: { findUnique: jest.Mock };
  };

  const makeCtx = (user: any, params: Record<string, string> = { id: 'res-1' }) =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user, params }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    prisma = {
      userDocument: { findUnique: jest.fn() },
      userExperience: { findUnique: jest.fn() },
      searchPreferences: { findUnique: jest.fn() },
      outreachTarget: { findUnique: jest.fn() },
    };
    guard = new ResourceOwnershipGuard(
      reflector as unknown as Reflector,
      prisma as unknown as PrismaService,
    );
  });

  it('allows access when no resource ownership metadata is defined', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    await expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).resolves.toBe(true);
  });

  it('enforces strict ownership even for admin users on personal :id resources', async () => {
    reflector.getAllAndOverride.mockReturnValue('document');
    prisma.userDocument.findUnique.mockResolvedValue({ userId: 'victim-user' });
    await expect(guard.canActivate(makeCtx({ id: 'admin-1', role: 'admin' }))).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.userDocument.findUnique).toHaveBeenCalledWith({
      where: { id: 'res-1' },
      select: { userId: true },
    });
  });

  it('allows owner access for document, experience, preference, and outreach_target', async () => {
    reflector.getAllAndOverride.mockReturnValue('document');
    prisma.userDocument.findUnique.mockResolvedValue({ userId: 'u1' });
    await expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).resolves.toBe(true);

    reflector.getAllAndOverride.mockReturnValue('experience');
    prisma.userExperience.findUnique.mockResolvedValue({ userId: 'u1' });
    await expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).resolves.toBe(true);

    reflector.getAllAndOverride.mockReturnValue('preference');
    prisma.searchPreferences.findUnique.mockResolvedValue({ userId: 'u1' });
    await expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).resolves.toBe(true);

    reflector.getAllAndOverride.mockReturnValue('outreach_target');
    prisma.outreachTarget.findUnique.mockResolvedValue({ userId: 'u1' });
    await expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).resolves.toBe(true);
  });

  it('throws ForbiddenException when resource belongs to a different user', async () => {
    reflector.getAllAndOverride.mockReturnValue('document');
    prisma.userDocument.findUnique.mockResolvedValue({ userId: 'other-user' });
    await expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('throws NotFoundException when target resource does not exist', async () => {
    reflector.getAllAndOverride.mockReturnValue('outreach_target');
    prisma.outreachTarget.findUnique.mockResolvedValue(null);
    await expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).rejects.toThrow(
      NotFoundException,
    );
  });

  it('fails closed for unknown resource types', async () => {
    reflector.getAllAndOverride.mockReturnValue('unknown_type');
    await expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).rejects.toThrow(
      ForbiddenException,
    );
  });
});
