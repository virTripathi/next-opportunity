import { Module } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { JobRepository } from './jobs.repository';
import { PrismaJobRepository } from './prisma-jobs.repository';

@Module({
  providers: [
    JobsService,
    {
      provide: JobRepository,
      useClass: PrismaJobRepository,
    },
  ],
  exports: [JobsService, JobRepository],
})
export class JobsModule {}
