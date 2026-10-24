import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { configuration } from './config/configuration';
import { StorageModule } from './storage/storage.module';
import { PreferencesModule } from './preferences/preferences.module';
import { JobsModule } from './jobs/jobs.module';
import { JobSourcesModule } from './job-sources/job-sources.module';
import { SearchModule } from './search/search.module';
import { RankingModule } from './ranking/ranking.module';
import { HealthModule } from './health/health.module';
import { ProfileModule } from './profile/profile.module';
import { DocumentsModule } from './documents/documents.module';
import { TraceMiddleware } from './common/middleware/trace.middleware';

@Module({
  imports: [
    // Config must be first so all other modules can inject ConfigService
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      // Validate at startup via our Zod schema inside configuration()
    }),
    StorageModule,
    PreferencesModule,
    JobsModule,
    JobSourcesModule,
    SearchModule,
    RankingModule,
    HealthModule,
    ProfileModule,
    DocumentsModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TraceMiddleware).forRoutes('*');
  }
}
