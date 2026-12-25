import { Module } from '@nestjs/common';
import { SearchService } from './search.service';
import { SearchController } from './search.controller';
import { JobsController } from '../jobs/jobs.controller';
import { JobApplicationsController } from '../jobs/job-applications.controller';
import { JobFeedbackController } from '../jobs/job-feedback.controller';
import { JobNotesController } from '../jobs/job-notes.controller';
import { JobTranslationService } from '../jobs/job-translation.service';
import { JobTailoringService } from '../jobs/job-tailoring.service';
import { JobSourcesModule } from '../job-sources/job-sources.module';
import { JobsModule } from '../jobs/jobs.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { RankingModule } from '../ranking/ranking.module';
import { StorageModule } from '../storage/storage.module';
import { DocumentsModule } from '../documents/documents.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';

@Module({
  imports: [
    JobSourcesModule,
    JobsModule,
    PreferencesModule,
    RankingModule,
    StorageModule,
    DocumentsModule,
    EmbeddingsModule,
  ],
  providers: [SearchService, JobTranslationService, JobTailoringService],
  controllers: [
    SearchController,
    JobApplicationsController,
    JobFeedbackController,
    JobNotesController,
    JobsController,
  ],
  exports: [SearchService, JobTranslationService, JobTailoringService],
})
export class SearchModule {}
