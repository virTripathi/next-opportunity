import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { PrismaService } from '../storage/prisma.service';
import { TransactionalMailService } from './transactional-mail.service';

@Injectable()
export class GmailRemindersService {
  private readonly logger = new Logger(GmailRemindersService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly mail: TransactionalMailService,
  ) {}

  async run() {
    const now = new Date();
    const reminders = this.db.gmailReminder;
    // A crashed worker may already have submitted. Never hand its lease to a second sender.
    const stale = await reminders.updateMany({
      where: { state: 'sending', updatedAt: { lt: new Date(now.getTime() - 300000) } },
      data: { state: 'unknown', lastError: 'Interrupted submission. Check provider history.' },
    });
    const rows = await reminders.findMany({
      where: { state: 'pending', dueAt: { lte: now } },
      orderBy: { dueAt: 'asc' },
      take: 100,
    });
    const result = { accepted: 0, failed: 0, unknown: stale.count, retry: 0, cancelled: 0 };
    for (const row of rows) {
      const claim = await reminders.updateMany({
        where: { id: row.id, state: 'pending', dueAt: { lte: now } },
        data: { state: 'sending', attempts: { increment: 1 } },
      });
      if (!claim.count) continue;
      const account = await this.db.userStorageAccount.findFirst({
        where: {
          id: row.accountId,
          provider: 'google_gmail',
          isDefault: true,
          user: { isActive: true },
          gmailReconnectRequired: false,
          gmailAuthorizedAt: row.authorizedAt,
          gmailAuthorizationExpiresAt: { gt: new Date() },
        },
        select: { accountIdentifier: true, gmailAuthorizationExpiresAt: true },
      });
      const where = { id: row.id, state: 'sending' };
      if (
        !account?.gmailAuthorizationExpiresAt ||
        (await this.db.mailSuppression.findUnique({
          where: { address: account.accountIdentifier.toLowerCase() },
        }))
      ) {
        await reminders.updateMany({ where, data: { state: 'cancelled' } });
        result.cancelled++;
        continue;
      }
      const link = new URL('/outreach', this.config.get('FRONTEND_URL', { infer: true })).href;
      const outcome = await this.mail.send({
        id: row.id,
        to: account.accountIdentifier,
        subject: 'Reconnect Gmail to keep Runglane in sync',
        text:
          'Your Gmail connection is expected to expire on ' +
          account.gmailAuthorizationExpiresAt.toUTCString() +
          '. To keep tracking application and LinkedIn updates, open Outreach and choose Reconnect Gmail.\n\n' +
          link +
          '\n\nYour saved jobs and applications will remain available.',
      });
      const state = outcome.state === 'retry' && row.attempts >= 2 ? 'failed' : outcome.state;
      result[state]++;
      if (outcome.state !== 'accepted')
        this.logger.error('Reminder ' + row.id + ' ' + state + ' ' + outcome.error);
      await reminders.updateMany({
        where,
        data: {
          provider: outcome.provider,
          state: state === 'retry' ? 'pending' : state,
          ...(state === 'retry' ? { dueAt: new Date(Date.now() + 3600000) } : {}),
          ...(outcome.state === 'accepted'
            ? { messageId: outcome.messageId, acceptedAt: new Date(), lastError: null }
            : { lastError: outcome.error }),
        },
      });
    }
    return result;
  }
}
