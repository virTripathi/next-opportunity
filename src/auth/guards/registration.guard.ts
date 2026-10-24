import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../storage/prisma.service';
import { AppConfig } from '../../config/configuration';

/**
 * RegistrationGuard enforces the single-user open-core model for Community Edition.
 *
 * In Community Edition (default):
 * - If user count === 0: Allows the first user to register (initial admin setup wizard).
 * - If user count >= 1: Permanently blocks subsequent registration attempts with 403 Forbidden.
 *
 * In Pro Edition:
 * - Unlocks multi-user registration.
 */
@Injectable()
export class RegistrationGuard implements CanActivate {
  private readonly logger = new Logger(RegistrationGuard.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  async canActivate(_context: ExecutionContext): Promise<boolean> {
    const edition = this.configService.get('APP_EDITION', { infer: true });

    if (edition === 'pro') {
      return true;
    }

    const userCount = await this.prisma.user.count();
    if (userCount >= 1) {
      this.logger.warn(
        'Blocked registration attempt: Next-Opportunity Community Edition is locked for a single user.',
      );
      throw new ForbiddenException(
        'Registration is disabled. Next-Opportunity Community Edition is configured for a single user.',
      );
    }

    return true;
  }
}
