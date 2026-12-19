import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Optional,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public, RequireStrictJwt } from '../auth/decorators/auth.decorators';
import { AppConfig } from '../config/configuration';
import { PrismaService } from '../storage/prisma.service';
import {
  JobFeedbackDto,
  JobFeedbackSchema,
  MissedJobDto,
  MissedJobSchema,
} from './dto/job-feedback.dto';
import { assertJobAccessible, timingSafeTokenEqual } from './job-access.util';
import { isSlackConfigured, notifyJobFeedback, notifyMissedJob } from './slack.util';

@ApiTags('Jobs')
@ApiBearerAuth('bearerAuth')
@Controller('jobs')
export class JobFeedbackController {
  private readonly logger = new Logger(JobFeedbackController.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly configService?: ConfigService<AppConfig, true>,
  ) {}

  @Get('feedback-config')
  @Public()
  @ApiOperation({
    summary: 'Check if feedback and missed job reporting features are enabled',
  })
  getFeedbackConfig(): { enabled: boolean } {
    return { enabled: isSlackConfigured() };
  }

  @Post('missed-job')
  @RequireStrictJwt()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Report a page where a job was missed by extension detection',
  })
  @ApiBody({ type: MissedJobDto })
  async reportMissedJob(
    @Body() body: MissedJobDto,
    @CurrentUser('id') userId?: string,
    @CurrentUser('email') userEmail?: string,
  ): Promise<{ success: boolean; message: string; reportId: string }> {
    if (!userId) {
      throw new UnauthorizedException('Authentication required to report a missed job');
    }

    if (!isSlackConfigured()) {
      throw new BadRequestException(
        'Reporting missed jobs is disabled because Slack integration is not configured',
      );
    }

    const validated = MissedJobSchema.parse(body);
    this.logger.log(`Missed job reported: ${validated.url}`);

    let domain = 'unknown';
    try {
      domain = new URL(validated.url).hostname.replace(/^www\./, '');
    } catch {
      domain = validated.url;
    }

    const domSnapshotStr =
      typeof validated.domSnapshot === 'string'
        ? validated.domSnapshot
        : validated.domSnapshot
          ? JSON.stringify(validated.domSnapshot)
          : null;

    let title = validated.title;
    if (
      !title &&
      typeof validated.domSnapshot === 'object' &&
      validated.domSnapshot &&
      'pageTitle' in validated.domSnapshot
    ) {
      title = (validated.domSnapshot as { pageTitle?: string }).pageTitle;
    }

    const report = await this.prisma.missedJobReport.create({
      data: {
        userId: userId ?? null,
        url: validated.url,
        domain,
        title: title ?? null,
        message: validated.message ?? null,
        domSnapshot: domSnapshotStr,
        metadata: validated.metadata ? JSON.stringify(validated.metadata) : null,
        status: 'REPORTED',
      },
    });

    await notifyMissedJob({
      reportId: report.id,
      url: validated.url,
      domain,
      title,
      message: validated.message,
      hasSnapshot: !!domSnapshotStr,
      metadata: validated.metadata,
      userEmail,
    });

    return {
      success: true,
      message: 'Missed job reported, persisted, and team notified',
      reportId: report.id,
    };
  }

  @Get('missed-job/:id')
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Fetch missed job report details for Switch agent or admin',
    description:
      'Authorized via x-switch-key header matching SWITCH_API_KEY or an authenticated admin JWT.',
  })
  async getMissedJobReport(
    @Param('id') id: string,
    @Headers('x-switch-key') switchKey?: string,
    @CurrentUser() user?: { id: string; role?: string },
  ) {
    const configuredSwitchKey =
      this.configService?.get('SWITCH_API_KEY', { infer: true }) || process.env.SWITCH_API_KEY;

    if (typeof switchKey === 'string' && switchKey.length > 0) {
      if (!configuredSwitchKey || !timingSafeTokenEqual(switchKey, configuredSwitchKey)) {
        throw new ForbiddenException('Invalid Switch API key');
      }
    } else if (user) {
      if (user.role !== 'admin') {
        throw new ForbiddenException('Admin role or valid x-switch-key required');
      }
    } else {
      throw new UnauthorizedException('Authentication or x-switch-key required');
    }

    const report = await this.prisma.missedJobReport.findUnique({ where: { id } });
    if (!report) {
      throw new NotFoundException(`MissedJobReport with ID "${id}" not found`);
    }

    let domSnapshot: unknown = report.domSnapshot;
    if (typeof report.domSnapshot === 'string') {
      try {
        domSnapshot = JSON.parse(report.domSnapshot);
      } catch {
        domSnapshot = report.domSnapshot;
      }
    }

    let metadata: unknown = report.metadata;
    if (typeof report.metadata === 'string') {
      try {
        metadata = JSON.parse(report.metadata);
      } catch {
        metadata = report.metadata;
      }
    }

    return {
      id: report.id,
      url: report.url,
      domain: report.domain,
      title: report.title,
      message: report.message,
      domSnapshot,
      metadata,
      status: report.status,
      createdAt: report.createdAt,
    };
  }

  @Post('feedback')
  @RequireStrictJwt()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Submit candidate feedback and page markdown for an evaluated job',
  })
  @ApiBody({ type: JobFeedbackDto })
  async submitJobFeedback(
    @CurrentUser('id') userId: string,
    @CurrentUser('email') userEmail: string,
    @Body() body: JobFeedbackDto,
  ): Promise<{ success: boolean; message: string }> {
    if (!isSlackConfigured()) {
      throw new BadRequestException(
        'Feedback is disabled because Slack integration is not configured',
      );
    }

    const validated = JobFeedbackSchema.parse(body);
    this.logger.log(`Job feedback submitted for job ${validated.jobId} by user ${userId}`);

    const job = await this.prisma.job.findUnique({
      where: { id: validated.jobId },
      select: { title: true, company: true, canonicalUrl: true, ownerUserId: true },
    });
    if (!job) {
      throw new NotFoundException(`Job with ID "${validated.jobId}" not found`);
    }
    assertJobAccessible(job, userId);

    const domSnapshotStr =
      typeof validated.domSnapshot === 'string'
        ? validated.domSnapshot
        : validated.domSnapshot
          ? JSON.stringify(validated.domSnapshot)
          : null;

    await this.prisma.jobFeedback.create({
      data: {
        userId,
        jobId: validated.jobId,
        feedback: validated.feedback.trim(),
        pageMarkdown: validated.pageMarkdown,
        domSnapshot: domSnapshotStr,
      },
    });

    await notifyJobFeedback({
      jobTitle: job.title || 'Unknown Title',
      company: job.company || 'Unknown Company',
      jobUrl: job.canonicalUrl || '',
      userEmail: userEmail || userId,
      feedback: validated.feedback.trim(),
      pageMarkdown: validated.pageMarkdown,
      hasSnapshot: Boolean(domSnapshotStr),
    });

    return { success: true, message: 'Feedback saved and team notified' };
  }
}
