import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { JwtPayload } from '../dto/auth.dto';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: string;
}

/**
 * CurrentUser decorator extracts the verified user identity from request context.
 * Prevents client-side parameter tampering (OWASP A01 / BOLA).
 */
export const CurrentUser = createParamDecorator(
  (data: keyof AuthenticatedUser | undefined, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser | undefined;

    if (!user) {
      return null;
    }

    return data ? user[data] : user;
  },
);
