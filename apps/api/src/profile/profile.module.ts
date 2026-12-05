import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { ProfileService } from './profile.service';
import { ProfileController } from './profile.controller';

@Module({
  imports: [StorageModule, PreferencesModule],
  controllers: [ProfileController],
  providers: [ProfileService],
  exports: [ProfileService],
})
export class ProfileModule {}
