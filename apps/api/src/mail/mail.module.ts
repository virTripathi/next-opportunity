import { MailEventsController } from './mail-events.controller';
import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { GmailRemindersController } from './gmail-reminders.controller';
import { GmailRemindersService } from './gmail-reminders.service';
import { TransactionalMailService } from './transactional-mail.service';

@Module({
  imports: [StorageModule],
  controllers: [GmailRemindersController, MailEventsController],
  exports: [TransactionalMailService],
  providers: [GmailRemindersService, TransactionalMailService],
})
export class MailModule {}
