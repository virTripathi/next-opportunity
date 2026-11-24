import { Module } from '@nestjs/common';
import { PreferencesService } from './preferences.service';
import { PreferencesRepository } from './preferences.repository';
import { PrismaPreferencesRepository } from './prisma-preferences.repository';
import { PreferencesController } from './preferences.controller';

@Module({
  controllers: [PreferencesController],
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
