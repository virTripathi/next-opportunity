import { Module } from '@nestjs/common';
import { SearchService } from './search.service';
import { SearchController } from './search.controller';
import { JobSourcesModule } from '../job-sources/job-sources.module';
import { JobsModule } from '../jobs/jobs.module';
import { PreferencesModule } from '../preferences/preferences.module';

import { RankingModule } from '../ranking/ranking.module';

@Module({
  imports: [JobSourcesModule, JobsModule, PreferencesModule, RankingModule],
  providers: [SearchService],
  controllers: [SearchController],
  exports: [SearchService],
})
export class SearchModule {}
