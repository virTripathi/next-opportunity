import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: { getAllAndOverride: jest.Mock };

  const makeCtx = (user: any) =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  it('allows access when no roles are required', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    expect(guard.canActivate(makeCtx({ id: 'u1', role: 'user' }))).toBe(true);
  });

  it('denies access when user or role is missing', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);
    expect(guard.canActivate(makeCtx(undefined))).toBe(false);
    expect(guard.canActivate(makeCtx({ id: 'u1' }))).toBe(false);
  });

  it('allows admin role and rejects mismatched user role', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin']);
    expect(guard.canActivate(makeCtx({ id: 'u1', role: 'admin' }))).toBe(true);
    expect(guard.canActivate(makeCtx({ id: 'u2', role: 'user' }))).toBe(false);
  });
});
