import {
  Body,
  Controller,
  Headers,
  Post,
  Req,
  UnauthorizedException,
  BadRequestException,
  RawBodyRequest,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Request } from 'express';
import { z } from 'zod';
import { Public } from '../auth/decorators/auth.decorators';
import { AppConfig } from '../config/configuration';
import { PrismaService } from '../storage/prisma.service';

function matches(actual: string, expected: string) {
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

@ApiExcludeController()
@Controller('internal/mail-events')
export class MailEventsController {
  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    private readonly db: PrismaService,
  ) {}

  @Public()
  @Post('resend')
  async resend(@Req() req: RawBodyRequest<Request>) {
    const secret = this.config.get('RESEND_WEBHOOK_SECRET', { infer: true });
    const id = req.get('svix-id'),
      timestamp = req.get('svix-timestamp');
    if (
      !secret ||
      !id ||
      !timestamp ||
      !/^\d+$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
      !req.rawBody
    )
      throw new UnauthorizedException();
    const digest = createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
      .update(id + '.' + timestamp + '.')
      .update(req.rawBody)
      .digest('base64');
    if (
      !req
        .get('svix-signature')
        ?.split(' ')
        .some((sig) => matches(sig, 'v1,' + digest))
    )
      throw new UnauthorizedException();
    const event = z
      .object({
        type: z.string(),
        data: z.object({ email_id: z.string().min(1), to: z.array(z.string().email()).min(1) }),
      })
      .safeParse(req.body);
    if (!event.success) throw new BadRequestException('Invalid Resend email event');
    const { type, data } = event.data;
    return this.record('resend', type, data.email_id, data.to);
  }

  @Public()
  @Post('brevo')
  async brevo(@Headers('authorization') authorization: string | undefined, @Body() body: unknown) {
    const secret = this.config.get('BREVO_WEBHOOK_SECRET', { infer: true });
    if (!secret || !matches(authorization ?? '', 'Bearer ' + secret))
      throw new UnauthorizedException();
    const event = z
      .object({ event: z.string(), email: z.string().email(), 'message-id': z.string().min(1) })
      .safeParse(body);
    if (!event.success) throw new BadRequestException('Invalid Brevo email event');
    return this.record('brevo', event.data.event, event.data['message-id'], [event.data.email]);
  }

  private async record(provider: string, type: string, id: string, addresses: string[]) {
    if (['email.bounced', 'email.complained', 'hard_bounce', 'spam'].includes(type)) {
      await this.db.mailSuppression.createMany({
        data: addresses.map((email) => ({ address: email.toLowerCase(), reason: type })),
        skipDuplicates: true,
      });
    } else if (type === 'email.delivered' || type === 'delivered') {
      const bare = id.replace(/^<|>$/g, '');
      await this.db.gmailReminder.updateMany({
        where: { provider, messageId: { in: [bare, '<' + bare + '>'] }, deliveredAt: null },
        data: { deliveredAt: new Date() },
      });
    }
    return { received: true };
  }
}
