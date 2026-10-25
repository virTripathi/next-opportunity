import { Module } from '@nestjs/common';
import { PreferencesService } from './preferences.service';
import { PreferencesRepository } from './preferences.repository';
import { PrismaPreferencesRepository } from './prisma-preferences.repository';

@Module({
  providers: [
    PreferencesService,
    {
      provide: PreferencesRepository,
      useClass: PrismaPreferencesRepository,
    },
  ],
  exports: [PreferencesService, PreferencesRepository],
})
export class PreferencesModule {}
