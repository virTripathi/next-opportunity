import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { ProfileModule } from '../profile/profile.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { AutofillSyncService } from './autofill-sync.service';

@Module({
  imports: [StorageModule, ProfileModule, PreferencesModule],
  providers: [AutofillSyncService],
  exports: [AutofillSyncService],
})
export class AutofillSyncModule {}
