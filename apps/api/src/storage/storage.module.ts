import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { InMemoryOAuthNonceStore, OAUTH_NONCE_STORE } from '../common/crypto/oauth-state.util';
import { BackgroundQuotaService } from '../common/quota/background-quota.service';

/**
 * StorageModule centralizes the database client lifecycle.
 * Marked @Global so PrismaService is available across all modules
 * without requiring explicit imports in every module.
 *
 * ADR: We use a global module for PrismaService because:
 * - Every module that touches the DB needs the client
 * - PrismaService owns connection lifecycle (onModuleInit / onModuleDestroy)
 * - This avoids prop-drilling the client through module imports
 */
@Global()
@Module({
  providers: [
    PrismaService,
    BackgroundQuotaService,
    {
      provide: OAUTH_NONCE_STORE,
      useFactory: () => new InMemoryOAuthNonceStore(),
    },
  ],
  exports: [PrismaService, BackgroundQuotaService, OAUTH_NONCE_STORE],
})
export class StorageModule {}
