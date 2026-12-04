import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * StrictJwtAuthGuard enforces Bearer JWT authentication unconditionally
 * with zero x-extension-key auto-login fallback.
 */
@Injectable()
export class StrictJwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser = unknown>(err: unknown, user: TUser): TUser {
    if (err || !user) {
      throw err instanceof Error
        ? err
        : new UnauthorizedException(
            'Bearer JWT authentication is required for autofill PII routes',
          );
    }
    return user;
  }
}
