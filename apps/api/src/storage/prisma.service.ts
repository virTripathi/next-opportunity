import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * PrismaService wraps PrismaClient and manages the connection lifecycle.
 * It connects on module init and disconnects cleanly on shutdown.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    if (process.env.DATABASE_URL?.startsWith('file:')) {
      try {
        await this.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
        await this.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
        await this.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
        this.logger.log('SQLite connection established with WAL mode and foreign keys enabled');
      } catch (err: unknown) {
        this.logger.warn(`Failed to configure SQLite PRAGMAs: ${(err as Error).message}`);
      }
    } else {
      this.logger.log('Database connection established');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Database connection closed');
  }
}
