import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { HttpModule } from '../common/http/http.module';
import { LocationsController } from './locations.controller';
import { LocationsRepository } from './locations.repository';
import { PrismaLocationsRepository } from './prisma-locations.repository';
import { LocationsSeederService } from './locations-seeder.service';
import { JobLocationResolverService } from './job-location-resolver.service';

@Module({
  imports: [StorageModule, HttpModule],
  controllers: [LocationsController],
  providers: [
    {
      provide: LocationsRepository,
      useClass: PrismaLocationsRepository,
    },
    LocationsSeederService,
    JobLocationResolverService,
  ],
  exports: [LocationsRepository, LocationsSeederService, JobLocationResolverService],
})
export class LocationsModule {}
