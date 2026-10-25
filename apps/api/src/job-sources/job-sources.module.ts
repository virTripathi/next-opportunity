import { Module } from '@nestjs/common';
import { ArbeitnowConnector } from './connectors/arbeitnow.connector';
import { RemotiveConnector } from './connectors/remotive.connector';
import { HnWhoIsHiringConnector } from './connectors/hn-who-is-hiring.connector';
import { JobSourceRegistry, CONNECTOR_PROVIDERS } from './registry/job-source.registry';
import { JobSourceConnector } from './contracts/job-source-connector';

@Module({
  providers: [
    ArbeitnowConnector,
    RemotiveConnector,
    HnWhoIsHiringConnector,
    {
      provide: CONNECTOR_PROVIDERS,
      useFactory: (
        arbeitnow: ArbeitnowConnector,
        remotive: RemotiveConnector,
        hn: HnWhoIsHiringConnector,
      ) => [arbeitnow, remotive, hn],
      inject: [ArbeitnowConnector, RemotiveConnector, HnWhoIsHiringConnector],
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
