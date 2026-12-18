import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { SponsorSyncService } from './sponsor-sync.service';

@Injectable()
export class SponsorSyncScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SponsorSyncScheduler.name);
  private intervalTimer: NodeJS.Timeout | null = null;
  private lastSyncedDate: string | null = null;

  constructor(
    private readonly syncService: SponsorSyncService,
    @Optional() private readonly configService?: ConfigService<AppConfig, true>,
  ) {}

  onModuleInit(): void {
    const isTest = this.configService?.get('NODE_ENV', { infer: true }) === 'test';
    const enabled = Boolean(this.configService?.get('SPONSOR_SYNC_ENABLED', { infer: true }));

    if (isTest || !enabled) {
      return;
    }

    this.intervalTimer = setInterval(() => {
      this.tick().catch((err) =>
        this.logger.error(`Sponsor sync scheduler tick failed: ${err.message}`, err.stack),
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
    const tz = this.configService?.get('SPONSOR_SYNC_TIMEZONE', { infer: true }) || 'UTC';
    const targetHour = this.configService?.get('SPONSOR_SYNC_HOUR', { infer: true }) ?? 3;

    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const dateKey = `${get('year')}-${get('month')}-${get('day')}`;
    const hour = Number.parseInt(get('hour'), 10);

    if (hour === targetHour && this.lastSyncedDate !== dateKey) {
      this.lastSyncedDate = dateKey;
      await this.syncService.syncAll();
    }
  }
}
