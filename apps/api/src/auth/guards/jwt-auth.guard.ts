import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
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
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const requireStrictJwt = this.reflector.getAllAndOverride<boolean>(REQUIRE_STRICT_JWT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest();
    const extensionKey = request.headers['x-extension-key'];

    if (!requireStrictJwt && extensionKey) {
      const configuredKey = this.configService.get('EXTENSION_API_KEY', { infer: true });
      if (!configuredKey || typeof extensionKey !== 'string' || extensionKey !== configuredKey) {
        throw new UnauthorizedException('Invalid extension API key');
      }

      // If valid extension key is provided and no Authorization Bearer header is present,
      // authenticate as the primary local user for community edition
      if (!request.headers['authorization']) {
        const localUser = await this.prisma.user.findFirst({
          orderBy: { createdAt: 'asc' },
        });
        if (localUser) {
          request.user = {
            id: localUser.id,
            email: localUser.email,
            role: localUser.role,
          };
          return true;
        }
      }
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
