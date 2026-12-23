import type { AuthStatusResponse } from '@nextop/shared-types';

export function signupLabel(status: AuthStatusResponse) {
  return status.hostedBeta
    ? 'Join Our Beta'
    : status.hasAdmin
      ? 'Create account'
      : 'Administrator setup';
}
