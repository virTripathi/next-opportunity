import { BoardDiscovery } from './boards/board-discovery';
import { providers } from './boards/providers';
import { BoardApi } from './boards/board-api';
import { BoardFeeds } from './boards/board-feeds';
import { BoardWorker } from './boards/board-worker';
import { BoardConnector } from './connectors/board.connector';
import { PrismaService } from '../storage/prisma.service';
import { Module } from '@nestjs/common';
import { ArbeitnowConnector } from './connectors/arbeitnow.connector';
import { RemotiveConnector } from './connectors/remotive.connector';
import { HnWhoIsHiringConnector } from './connectors/hn-who-is-hiring.connector';
import { JobSourceRegistry, CONNECTOR_PROVIDERS } from './registry/job-source.registry';
import { JobSourceConnector } from './contracts/job-source-connector';

@Module({
  providers: [
    BoardDiscovery,
    BoardFeeds,
    BoardApi,
    BoardWorker,
    ArbeitnowConnector,
    RemotiveConnector,
    HnWhoIsHiringConnector,
    {
      provide: CONNECTOR_PROVIDERS,
      useFactory: (
        arbeitnow: ArbeitnowConnector,
        remotive: RemotiveConnector,
        hn: HnWhoIsHiringConnector,
        db: PrismaService,
      ) => [arbeitnow, remotive, hn, ...providers.map((id) => new BoardConnector(id, db))],
      inject: [ArbeitnowConnector, RemotiveConnector, HnWhoIsHiringConnector, PrismaService],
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
