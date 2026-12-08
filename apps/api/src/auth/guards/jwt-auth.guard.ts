import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { ExtractJwt } from 'passport-jwt';
import { EncryptionUtil } from '../../common/crypto/encryption';
import { IS_PUBLIC_KEY, REQUIRE_STRICT_JWT_KEY } from '../decorators/auth.decorators';
import { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../storage/prisma.service';

/**
 * JwtAuthGuard enforces valid JWT authentication across the application.
 * Routes marked with @Public() bypass this check.
 * Supports x-extension-key fallback unless @RequireStrictJwt() is applied.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(
    private readonly reflector: Reflector,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      // Optionally hydrate authenticated user when Bearer/cookie JWT is present on @Public routes
      if (request.headers['authorization'] || request.cookies?.['access_token']) {
        try {
          await super.canActivate(context);
        } catch {
          // Public route remains accessible without valid JWT
        }
      }
      return true;
    }

    const requireStrictJwt = this.reflector.getAllAndOverride<boolean>(REQUIRE_STRICT_JWT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Prefer Bearer JWT / cookie auth whenever Authorization header is present
    if (request.headers['authorization']) {
      const hasBearer = Boolean(ExtractJwt.fromAuthHeaderAsBearerToken()(request));
      const activated = await (super.canActivate(context) as Promise<boolean>);
      if (activated && hasBearer) {
        request._jwtBearerAuthenticated = true;
      }
      return activated;
    }
    const extensionKey = request.headers['x-extension-key'];

    if (!requireStrictJwt && extensionKey) {
      const configuredKey = this.configService.get('EXTENSION_API_KEY', { infer: true });
      if (
        !configuredKey ||
        typeof extensionKey !== 'string' ||
        !EncryptionUtil.timingSafeEqual(extensionKey, configuredKey)
      ) {
        throw new UnauthorizedException('Invalid extension API key');
      }

      const edition = this.configService.get('APP_EDITION', { infer: true });
      if (edition === 'pro') {
        throw new UnauthorizedException(
          'Please sign in with your account credentials in Pro edition',
        );
      }

      // Authenticate as the active primary local user in Community Edition when no Bearer token is provided
      const localUser = await this.prisma.user.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
      });
      if (!localUser) {
        throw new UnauthorizedException('No active user account found for extension access');
      }
      request.user = {
        id: localUser.id,
        email: localUser.email,
        role: localUser.role,
      };
      return true;
    }

    return super.canActivate(context) as Promise<boolean>;
  }

  handleRequest(err: any, user: any, _info: any) {
    if (err || !user) {
      throw err || new UnauthorizedException('Authentication credentials missing or expired');
    }
    return user;
  }
}
