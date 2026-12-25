import type { AuthStatusResponse } from '@runglane/shared-types';

export function signupLabel(status: AuthStatusResponse) {
  return status.hostedBeta
    ? 'Join Our Beta'
    : status.hasAdmin
      ? 'Create account'
      : 'Administrator setup';
}
