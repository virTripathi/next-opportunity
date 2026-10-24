import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, PrismaHealthIndicator } from '@nestjs/terminus';
import { PrismaService } from '../storage/prisma.service';

import { Public } from '../auth/decorators/auth.decorators';
import { BypassResponseEnvelope } from '../common/decorators/response.decorator';

/**
 * HealthController — minimal diagnostic endpoint.
 *
 * GET /health — returns application and database connectivity status.
 *
 * SECURITY: This endpoint does not expose configuration, secrets,
 * filesystem paths, or internal error details.
 */
@BypassResponseEnvelope()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaHealth: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([() => this.prismaHealth.pingCheck('database', this.prisma)]);
  }
}
