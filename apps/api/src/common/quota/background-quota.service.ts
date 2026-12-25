import { Injectable, Logger } from '@nestjs/common';
import {
  BACKGROUND_OUTREACH_CALL_LIMIT,
  BACKGROUND_RANKING_CALL_LIMIT,
  BACKGROUND_RANKING_HIGH_MATCH_LIMIT,
  BACKGROUND_RANKING_HIGH_MATCH_SCORE,
} from '@runglane/shared-types';
import { PrismaService } from '../../storage/prisma.service';

/**
 * Enforces daily per-user server-key quotas for unattended background workers:
 * - Ranking worker: max 50 calls/day OR max 5 high-match (>= 80%) jobs/day (whichever hits first)
 * - Outreach scheduler: separate max 50 calls/day
 */
@Injectable()
export class BackgroundQuotaService {
  private readonly logger = new Logger(BackgroundQuotaService.name);

  constructor(private readonly prisma: PrismaService) {}

  getDateKey(now = new Date()): string {
    return now.toISOString().slice(0, 10);
  }

  private hasQuotaDelegate(): boolean {
    return typeof this.prisma.userDailyAiQuota?.updateMany === 'function';
  }

  private async ensureQuotaRow(userId: string, dateKey: string): Promise<void> {
    try {
      await this.prisma.userDailyAiQuota.create({
        data: { userId, dateKey },
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code !== 'P2002') {
        throw err;
      }
    }
  }

  async tryConsumeRankingCall(userId: string, now = new Date()): Promise<boolean> {
    if (!this.hasQuotaDelegate()) {
      return true;
    }
    const dateKey = this.getDateKey(now);
    await this.ensureQuotaRow(userId, dateKey);

    const updated = await this.prisma.userDailyAiQuota.updateMany({
      where: {
        userId,
        dateKey,
        rankingCallsUsed: { lt: BACKGROUND_RANKING_CALL_LIMIT },
        rankingHighMatchCount: { lt: BACKGROUND_RANKING_HIGH_MATCH_LIMIT },
      },
      data: {
        rankingCallsUsed: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      this.logger.debug(`Daily background ranking quota reached for user ${userId} (${dateKey})`);
      return false;
    }
    return true;
  }

  async recordRankingHighMatch(userId: string, score: number, now = new Date()): Promise<void> {
    if (!this.hasQuotaDelegate() || score < BACKGROUND_RANKING_HIGH_MATCH_SCORE) {
      return;
    }
    const dateKey = this.getDateKey(now);
    await this.ensureQuotaRow(userId, dateKey);
    await this.prisma.userDailyAiQuota.updateMany({
      where: {
        userId,
        dateKey,
        rankingHighMatchCount: { lt: BACKGROUND_RANKING_HIGH_MATCH_LIMIT },
      },
      data: {
        rankingHighMatchCount: { increment: 1 },
      },
    });
  }

  async tryConsumeOutreachCall(userId: string, now = new Date()): Promise<boolean> {
    if (!this.hasQuotaDelegate()) {
      return true;
    }
    const dateKey = this.getDateKey(now);
    await this.ensureQuotaRow(userId, dateKey);

    const updated = await this.prisma.userDailyAiQuota.updateMany({
      where: {
        userId,
        dateKey,
        outreachCallsUsed: { lt: BACKGROUND_OUTREACH_CALL_LIMIT },
      },
      data: {
        outreachCallsUsed: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      this.logger.debug(`Daily background outreach quota reached for user ${userId} (${dateKey})`);
      return false;
    }
    return true;
  }
}
