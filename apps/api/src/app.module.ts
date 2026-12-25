import { MailModule } from './mail/mail.module';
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
import { AutofillModule } from './autofill/autofill.module';
import { OutreachModule } from './outreach/outreach.module';
import { LocationsModule } from './locations/locations.module';
import { SponsorsModule } from './sponsors/sponsors.module';
import { EmbeddingsModule } from './embeddings/embeddings.module';
import { HttpModule } from './common/http/http.module';
import { TraceMiddleware } from './common/middleware/trace.middleware';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { RolesGuard } from './auth/guards/roles.guard';
import { ResourceOwnershipGuard } from './auth/guards/resource-ownership.guard';
import { CsrfOriginGuard } from './auth/guards/csrf-origin.guard';
import { TransformResponseInterceptor } from './common/interceptors/transform-response.interceptor';
import { ByokInterceptor } from './common/interceptors/byok.interceptor';

@Module({
  imports: [
    // Config must be first so all other modules can inject ConfigService
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      // Validate at startup via our Zod schema inside configuration()
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 120, // 120 req / minute baseline
      },
    ]),
    HttpModule,
    AuthModule,
    StorageModule,
    PreferencesModule,
    JobsModule,
    JobSourcesModule,
    SearchModule,
    RankingModule,
    HealthModule,
    ProfileModule,
    DocumentsModule,
    AutofillModule,
    OutreachModule,
    MailModule,
    LocationsModule,
    SponsorsModule,
    EmbeddingsModule,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformResponseInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ByokInterceptor,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfOriginGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ResourceOwnershipGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(TraceMiddleware).forRoutes('*');
  }
}
