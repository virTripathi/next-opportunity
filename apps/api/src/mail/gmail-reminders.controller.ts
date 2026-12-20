import {
  Controller,
  Headers,
  Post,
  UnauthorizedException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/decorators/auth.decorators';
import { AppConfig } from '../config/configuration';
import { GmailRemindersService } from './gmail-reminders.service';

@ApiExcludeController()
@Controller('internal/gmail-reminders')
export class GmailRemindersController {
  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    private readonly reminders: GmailRemindersService,
  ) {}
  @Public()
  @Post()
  async run(@Headers('authorization') header?: string) {
    const secret = this.config.get('GMAIL_REMINDER_CRON_SECRET', { infer: true });
    if (!this.config.get('GMAIL_TEST_REMINDERS_ENABLED', { infer: true }) || !secret)
      throw new NotFoundException();
    const expected = Buffer.from('Bearer ' + secret);
    const received = Buffer.from(header ?? '');
    if (received.length !== expected.length || !timingSafeEqual(received, expected))
      throw new UnauthorizedException();
    const result = await this.reminders.run();
    if (result.failed || result.unknown || result.retry)
      throw new ServiceUnavailableException({
        message:
          'Gmail reminder submissions incomplete. Failed ' +
          result.failed +
          ', unknown ' +
          result.unknown +
          ', retry ' +
          result.retry,
        ...result,
      });
    return result;
  }
}
