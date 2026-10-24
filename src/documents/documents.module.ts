import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { DocumentsService } from './documents.service';
import { DocumentsController } from './documents.controller';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { GoogleDriveStorageProvider } from './storage/google-drive.storage-provider';
import { S3StorageProvider } from './storage/s3.storage-provider';
import { LocalStorageProvider } from './storage/local.storage-provider';

@Module({
  imports: [StorageModule],
  controllers: [DocumentsController],
  providers: [
    DocumentsService,
    StorageProviderRegistry,
    GoogleDriveStorageProvider,
    S3StorageProvider,
    LocalStorageProvider,
  ],
  exports: [DocumentsService, StorageProviderRegistry],
})
export class DocumentsModule {}
