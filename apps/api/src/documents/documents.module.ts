import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { RankingModule } from '../ranking/ranking.module';
import { ProfileModule } from '../profile/profile.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { AutofillSyncModule } from '../autofill/autofill-sync.module';
import { OutreachModule } from '../outreach/outreach.module';
import { DocumentsService } from './documents.service';
import { DriveAccountService } from './drive-account.service';
import { DocumentWorkspaceService } from './document-workspace.service';
import { DocumentsController } from './documents.controller';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { GoogleDriveStorageProvider } from './storage/google-drive.storage-provider';
import { LocalStorageProvider } from './storage/local.storage-provider';
import { HeuristicExtractorService } from './extraction/heuristic-extractor.service';
import { LlmExtractorService } from './extraction/llm-extractor.service';
import { ReconciliationService } from './extraction/reconciliation.service';
import { DocumentIntelligenceService } from './extraction/document-intelligence.service';
import { PdfParserService } from './extraction/pdf-parser.service';

@Module({
  imports: [
    StorageModule,
    RankingModule,
    ProfileModule,
    PreferencesModule,
    AutofillSyncModule,
    OutreachModule,
  ],
  controllers: [DocumentsController],
  providers: [
    DocumentsService,
    DriveAccountService,
    DocumentWorkspaceService,
    StorageProviderRegistry,
    GoogleDriveStorageProvider,
    LocalStorageProvider,
    PdfParserService,
    HeuristicExtractorService,
    LlmExtractorService,
    ReconciliationService,
    DocumentIntelligenceService,
  ],
  exports: [
    DocumentsService,
    DriveAccountService,
    DocumentWorkspaceService,
    StorageProviderRegistry,
    PdfParserService,
    DocumentIntelligenceService,
    ReconciliationService,
  ],
})
export class DocumentsModule {}
