import { Module } from '@nestjs/common';
import { FixtureConnector } from './connectors/fixture.connector';
import { JobSourceRegistry, CONNECTOR_PROVIDERS } from './registry/job-source.registry';

/**
 * JobSourcesModule registers all available connectors and exposes
 * the registry for use by the SearchModule.
 *
 * To add a new connector:
 * 1. Create a class in src/job-sources/connectors/ implementing JobSourceConnector
 * 2. Add it to the providers array below (both as itself and in CONNECTOR_PROVIDERS)
 */
@Module({
  providers: [
    FixtureConnector,
    {
      provide: CONNECTOR_PROVIDERS,
      useFactory: (fixture: FixtureConnector) => [fixture],
      inject: [FixtureConnector],
    },
    {
      provide: JobSourceRegistry,
      useFactory: (connectors: FixtureConnector[]) => new JobSourceRegistry(connectors),
      inject: [CONNECTOR_PROVIDERS],
    },
  ],
  exports: [JobSourceRegistry],
})
export class JobSourcesModule {}
