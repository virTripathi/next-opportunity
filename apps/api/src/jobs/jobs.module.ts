import { Module } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { JobRepository } from './jobs.repository';
import { PrismaJobRepository } from './prisma-jobs.repository';
import { JobNotesService } from './job-notes.service';
import { JobPdfExportService } from './job-pdf-export.service';

@Module({
  providers: [
    JobsService,
    JobNotesService,
    JobPdfExportService,
    {
      provide: JobRepository,
      useClass: PrismaJobRepository,
    },
  ],
  exports: [JobsService, JobRepository, JobNotesService, JobPdfExportService],
})
export class JobsModule {}
