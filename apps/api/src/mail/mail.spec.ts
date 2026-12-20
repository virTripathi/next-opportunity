import { createHmac } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { TransactionalMailService } from './transactional-mail.service';
import { GmailRemindersService } from './gmail-reminders.service';
import { GmailRemindersController } from './gmail-reminders.controller';
import { MailEventsController } from './mail-events.controller';

const config: any = {
  get: (key: string) =>
    (
      ({
        EMAIL_FROM: 'notifications@example.org',
        RESEND_API_KEY: 'primary',
        BREVO_API_KEY: 'secondary',
        GMAIL_TEST_REMINDERS_ENABLED: true,
        GMAIL_REMINDER_CRON_SECRET: 'test-secret',
        FRONTEND_URL: 'https://app.example.org',
        RESEND_WEBHOOK_SECRET: 'whsec_' + Buffer.from('secret').toString('base64'),
        BREVO_WEBHOOK_SECRET: 'brevo-secret',
      }) as Record<string, unknown>
    )[key],
};
describe('mail delivery', () => {
  const sender = new TransactionalMailService(config);
  const mail = { to: 'recipient@example.org', subject: 'Reconnect', text: 'renew', id: '1' };
  afterEach(() => jest.restoreAllMocks());
  it('uses Brevo on explicit rejection', async () => {
    const post = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(Response.json({ messageId: 'b1' }));
    expect(await sender.send(mail)).toEqual({
      state: 'accepted',
      messageId: 'b1',
      provider: 'brevo',
    });
    expect(post.mock.calls[0][1]?.headers).toHaveProperty('Idempotency-Key', 'gmail-reminder/1');
    expect(post.mock.calls[1][1]?.headers).toHaveProperty('api-key', 'secondary');
  });
  it.each([400, 401, 408, 500, 503])('does not replay a send on %i', async (status) => {
    const post = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, { status }));
    expect((await sender.send(mail)).state).toBe(
      status >= 500 || status === 408 ? 'unknown' : 'failed',
    );
    expect(post).toHaveBeenCalledTimes(1);
  });
  it('holds a timed-out request for reconciliation', async () => {
    const post = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Timeout'));
    expect((await sender.send(mail)).state).toBe('unknown');
    expect(post).toHaveBeenCalledTimes(1);
  });
  it('requires the scheduler secret', async () => {
    const run = jest.fn();
    const controller = new GmailRemindersController(config, { run } as any);
    await expect(controller.run('Bearer wrong')).rejects.toThrow(UnauthorizedException);
    expect(run).not.toHaveBeenCalled();
  });
  it('claims once across simultaneous ticks', async () => {
    let claimed = false;
    const db: any = {
      gmailReminder: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: '1', accountId: 'u', attempts: 0, authorizedAt: new Date() }]),
        updateMany: jest.fn(async ({ data }) => {
          if (data.state !== 'sending') return { count: 0 };
          if (claimed) return { count: 0 };
          claimed = true;
          return { count: 1 };
        }),
      },
      userStorageAccount: {
        findFirst: jest.fn().mockResolvedValue({
          accountIdentifier: mail.to,
          gmailAuthorizationExpiresAt: new Date(Date.now() + 86400000),
        }),
      },
      mailSuppression: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const send = jest
      .fn()
      .mockResolvedValue({ state: 'accepted', provider: 'resend', messageId: 'r1' });
    const reminders = new GmailRemindersService(db, config, { send } as any);
    await Promise.all([reminders.run(), reminders.run()]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].text).toContain('https://app.example.org/outreach');
    expect(db.gmailReminder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ acceptedAt: expect.any(Date), messageId: 'r1' }),
      }),
    );
    claimed = false;
    db.mailSuppression.findUnique.mockResolvedValue({ reason: 'spam' });
    expect((await reminders.run()).cancelled).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('accepts signed events only and shares suppressions', async () => {
    const createMany = jest.fn();
    const events = new MailEventsController(config, { mailSuppression: { createMany } } as any);
    const body = { type: 'email.bounced', data: { email_id: 'id', to: [mail.to] } };
    const rawBody = Buffer.from(JSON.stringify(body));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const headers: Record<string, string> = { 'svix-id': 'id', 'svix-timestamp': timestamp };
    const req: any = { body, rawBody, get: (key: string) => headers[key] };
    await expect(events.resend(req)).rejects.toThrow(UnauthorizedException);
    headers['svix-signature'] =
      'v1,' +
      createHmac('sha256', 'secret')
        .update('id.' + timestamp + '.')
        .update(rawBody)
        .digest('base64');
    await events.resend(req);
    await expect(events.brevo('Bearer wrong', {})).rejects.toThrow(UnauthorizedException);
    await events.brevo('Bearer brevo-secret', {
      event: 'spam',
      email: mail.to,
      'message-id': 'id',
    });
    expect(createMany).toHaveBeenCalledTimes(2);
    expect(createMany).toHaveBeenLastCalledWith({
      data: [{ address: mail.to, reason: 'spam' }],
      skipDuplicates: true,
    });
  });
});
