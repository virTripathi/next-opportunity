import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { RequestContext } from '../../common/context/request-context';
import { PrismaService } from '../../storage/prisma.service';
import { OutreachJobsService } from './outreach-jobs.service';

/**
 * Lightweight timezone-aware wall-clock scheduler for Morning Intake (08:00)
 * and Evening Acceptance Sync (17:00). Automatically skipped in test mode.
 */
@Injectable()
export class OutreachSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutreachSchedulerService.name);
  private intervalTimer: NodeJS.Timeout | null = null;
  private lastMorningDate: string | null = null;
  private lastEveningDate: string | null = null;

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly prisma: PrismaService,
    private readonly outreachJobs: OutreachJobsService,
  ) {}

  onModuleInit(): void {
    const rawEnabled = this.configService.get('OUTREACH_JOBS_ENABLED', { infer: true });
    const enabled = (rawEnabled as unknown) === true || (rawEnabled as unknown) === 'true';
    const isTest = this.configService.get('NODE_ENV', { infer: true }) === 'test';

    if (!enabled || isTest) {
      this.logger.log('Outreach scheduled cron jobs disabled/inactive.');
      return;
    }

    const tz = this.configService.get('OUTREACH_TIMEZONE', { infer: true });
    const mh = this.configService.get('OUTREACH_MORNING_HOUR', { infer: true });
    const mm = this.configService.get('OUTREACH_MORNING_MINUTE', { infer: true });
    const eh = this.configService.get('OUTREACH_EVENING_HOUR', { infer: true });
    const em = this.configService.get('OUTREACH_EVENING_MINUTE', { infer: true });

    this.logger.log(
      `Outreach scheduler active (${tz}): morning ${String(mh).padStart(2, '0')}:${String(mm).padStart(2, '0')}, evening ${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`,
    );

    this.intervalTimer = setInterval(() => {
      this.tick().catch((err) =>
        this.logger.error(`Outreach scheduler tick failed: ${err.message}`, err.stack),
      );
    }, 60_000);
    this.intervalTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  async tick(now = new Date()): Promise<void> {
    const tz = this.configService.get('OUTREACH_TIMEZONE', { infer: true }) || 'UTC';
    const { dateKey, hour, minute } = this.getLocalClock(now, tz);

    const morningHour = this.configService.get('OUTREACH_MORNING_HOUR', { infer: true });
    const morningMinute = this.configService.get('OUTREACH_MORNING_MINUTE', { infer: true });
    const eveningHour = this.configService.get('OUTREACH_EVENING_HOUR', { infer: true });
    const eveningMinute = this.configService.get('OUTREACH_EVENING_MINUTE', { infer: true });

    const shouldRunMorning =
      hour === morningHour && minute === morningMinute && this.lastMorningDate !== dateKey;
    const shouldRunEvening =
      hour === eveningHour && minute === eveningMinute && this.lastEveningDate !== dateKey;

    if (!shouldRunMorning && !shouldRunEvening) {
      return;
    }

    const users = await this.prisma.user.findMany({
      where: { isActive: true },
      select: { id: true },
    });

    if (shouldRunMorning) {
      this.lastMorningDate = dateKey;
      for (const user of users) {
        try {
          await RequestContext.run(
            {
              traceId: RequestContext.generateTraceId('outreach'),
              source: 'worker',
              userId: user.id,
              backgroundDomain: 'outreach',
            },
            () => this.outreachJobs.runMorningIntake(user.id),
          );
        } catch (err: any) {
          this.logger.warn(`Scheduled morning intake failed for ${user.id}: ${err.message}`);
        }
      }
    }

    if (shouldRunEvening) {
      this.lastEveningDate = dateKey;
      for (const user of users) {
        try {
          await RequestContext.run(
            {
              traceId: RequestContext.generateTraceId('outreach'),
              source: 'worker',
              userId: user.id,
              backgroundDomain: 'outreach',
            },
            () => this.outreachJobs.runEveningSync(user.id),
          );
        } catch (err: any) {
          this.logger.warn(`Scheduled evening sync failed for ${user.id}: ${err.message}`);
        }
      }
    }
  }

  private getLocalClock(
    now: Date,
    timeZone: string,
  ): { dateKey: string; hour: number; minute: number } {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(now);

      const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
      const dateKey = `${get('year')}-${get('month')}-${get('day')}`;
      return {
        dateKey,
        hour: Number(get('hour')) % 24,
        minute: Number(get('minute')),
      };
    } catch {
      return {
        dateKey: now.toISOString().slice(0, 10),
        hour: now.getUTCHours(),
        minute: now.getUTCMinutes(),
      };
    }
  }
}
