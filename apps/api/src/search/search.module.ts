import { Module } from '@nestjs/common';
import { SearchService } from './search.service';
import { SearchController } from './search.controller';
import { JobsController } from '../jobs/jobs.controller';
import { JobSourcesModule } from '../job-sources/job-sources.module';
import { JobsModule } from '../jobs/jobs.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { RankingModule } from '../ranking/ranking.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [JobSourcesModule, JobsModule, PreferencesModule, RankingModule, StorageModule],
  providers: [SearchService],
  controllers: [SearchController, JobsController],
  exports: [SearchService],
})
export class SearchModule {}
