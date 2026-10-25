import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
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
@ApiTags('Health')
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
  @ApiOperation({
    summary: 'Health check probe',
    description:
      'Verifies service uptime and database connectivity. Bypasses the unified response envelope.',
  })
  @ApiResponse({
    status: 200,
    description: 'Service and database are healthy',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', example: 'ok' },
        info: {
          type: 'object',
          properties: {
            database: {
              type: 'object',
              properties: { status: { type: 'string', example: 'up' } },
            },
          },
        },
        error: { type: 'object' },
        details: {
          type: 'object',
          properties: {
            database: {
              type: 'object',
              properties: { status: { type: 'string', example: 'up' } },
            },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 503,
    description: 'Service or database is unhealthy',
  })
  check() {
    return this.health.check([() => this.prismaHealth.pingCheck('database', this.prisma)]);
  }
}
