import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { RankingModule } from '../ranking/ranking.module';
import { OutreachController } from './outreach.controller';
import { GmailOAuthService } from './services/gmail-oauth.service';
import { GmailClientService } from './services/gmail-client.service';
import { ApplicationEmailParser } from './parsers/application-email.parser';
import { LinkedInEmailParser } from './parsers/linkedin-email.parser';
import { PeopleSearchUrlBuilder } from './engine/people-search-url.builder';
import { OutreachDraftGenerator } from './engine/outreach-draft.generator';
import { OutreachService } from './services/outreach.service';
import { OutreachJobsService } from './services/outreach-jobs.service';
import { OutreachSchedulerService } from './services/outreach-scheduler.service';
import { NetworkConnectionsService } from './services/network-connections.service';

@Module({
  imports: [StorageModule, RankingModule],
  controllers: [OutreachController],
  providers: [
    GmailOAuthService,
    GmailClientService,
    ApplicationEmailParser,
    LinkedInEmailParser,
    PeopleSearchUrlBuilder,
    OutreachDraftGenerator,
    NetworkConnectionsService,
    OutreachService,
    OutreachJobsService,
    OutreachSchedulerService,
  ],
  exports: [GmailOAuthService, NetworkConnectionsService, OutreachService, OutreachJobsService],
})
export class OutreachModule {}
