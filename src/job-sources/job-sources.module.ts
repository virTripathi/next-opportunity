import { Module } from '@nestjs/common';
import { FixtureConnector } from './connectors/fixture.connector';
import { ArbeitnowConnector } from './connectors/arbeitnow.connector';
import { RemotiveConnector } from './connectors/remotive.connector';
import { HnWhoIsHiringConnector } from './connectors/hn-who-is-hiring.connector';
import { JobSourceRegistry, CONNECTOR_PROVIDERS } from './registry/job-source.registry';
import { JobSourceConnector } from './contracts/job-source-connector';

@Module({
  providers: [
    FixtureConnector,
    ArbeitnowConnector,
    RemotiveConnector,
    HnWhoIsHiringConnector,
    {
      provide: CONNECTOR_PROVIDERS,
      useFactory: (
        fixture: FixtureConnector,
        arbeitnow: ArbeitnowConnector,
        remotive: RemotiveConnector,
        hn: HnWhoIsHiringConnector,
      ) => [fixture, arbeitnow, remotive, hn],
      inject: [FixtureConnector, ArbeitnowConnector, RemotiveConnector, HnWhoIsHiringConnector],
    },
    {
      provide: JobSourceRegistry,
      useFactory: (connectors: JobSourceConnector[]) => new JobSourceRegistry(connectors),
      inject: [CONNECTOR_PROVIDERS],
    },
  ],
  exports: [JobSourceRegistry],
})
export class JobSourcesModule {}
