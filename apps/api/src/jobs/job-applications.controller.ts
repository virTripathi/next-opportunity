import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireStrictJwt } from '../auth/decorators/auth.decorators';
import { PrismaService } from '../storage/prisma.service';
import {
  TrackApplicationDto,
  TrackApplicationSchema,
  UpdateApplicationDto,
  UpdateApplicationSchema,
} from './dto/job-application.dto';
import { computeApplicationCalibration } from './application-calibration.util';
import { assertJobAccessible } from './job-access.util';

@ApiTags('Jobs')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('jobs/applications')
export class JobApplicationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    summary: 'List tracked job applications',
    description:
      'Retrieves job applications tracked by the authenticated user with optional status filter.',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['VIEWED', 'SAVED', 'APPLIED', 'INTERVIEWING', 'OFFERED', 'REJECTED'],
  })
  async getApplications(@CurrentUser('id') userId: string, @Query('status') status?: string) {
    const applications = await this.prisma.jobApplication.findMany({
      where: {
        userId,
        ...(status ? { status } : {}),
      },
      include: {
        job: true,
      },
      orderBy: { updatedAt: 'desc' },
    });

    if (applications.length === 0 || typeof this.prisma.jobNote?.findMany !== 'function') {
      return applications;
    }

    const jobIds = Array.from(new Set(applications.map((a) => a.jobId)));
    const notes = await this.prisma.jobNote.findMany({
      where: { userId, jobId: { in: jobIds } },
      orderBy: { createdAt: 'desc' },
    });

    const notesByJob = new Map<string, typeof notes>();
    for (const note of notes) {
      const existing = notesByJob.get(note.jobId) ?? [];
      existing.push(note);
      notesByJob.set(note.jobId, existing);
    }

    return applications.map((app) => {
      const jobNotes = notesByJob.get(app.jobId) ?? [];
      return {
        ...app,
        notes: jobNotes[0]?.content ?? app.notes ?? null,
        notesList: jobNotes,
      };
    });
  }

  @Get('calibration')
  @ApiOperation({
    summary: 'Get score-bucket outcome calibration',
    description:
      'Aggregates tracked application outcomes across score buckets and scoring engines to measure real callback calibration.',
  })
  async getCalibration(@CurrentUser('id') userId: string) {
    const applications = await this.prisma.jobApplication.findMany({
      where: { userId },
      select: { jobId: true, status: true },
    });

    if (applications.length === 0) {
      return computeApplicationCalibration([], new Map());
    }

    const jobIds = Array.from(new Set(applications.map((a) => a.jobId)));
    const scores =
      typeof this.prisma.jobScore?.findMany === 'function'
        ? await this.prisma.jobScore.findMany({
            where: { userId, jobId: { in: jobIds } },
            orderBy: { scoredAt: 'desc' },
            select: { jobId: true, score: true, rankingVersion: true },
          })
        : [];

    const latestByJob = new Map<string, { score: number; rankingVersion: string }>();
    for (const s of scores) {
      if (!latestByJob.has(s.jobId)) {
        latestByJob.set(s.jobId, { score: s.score, rankingVersion: s.rankingVersion });
      }
    }

    return computeApplicationCalibration(applications, latestByJob);
  }

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary: 'Track a job application',
    description: 'Saves or updates application status for a specific job.',
  })
  async trackApplication(@CurrentUser('id') userId: string, @Body() body: TrackApplicationDto) {
    const validated = TrackApplicationSchema.parse(body);

    const job = await this.prisma.job.findUnique({
      where: { id: validated.jobId },
    });

    if (!job) {
      throw new NotFoundException(`Job with ID "${validated.jobId}" not found`);
    }
    assertJobAccessible(job, userId);

    if (validated.status === 'VIEWED' || validated.status === 'SAVED') {
      const { jobId, status, notes } = validated;
      return this.prisma.$transaction(async (tx) => {
        await tx.jobApplication.createMany({
          data: [{ userId, jobId, status, notes }],
          skipDuplicates: true,
        });
        if (status === 'SAVED') {
          const saved = await tx.jobApplication.updateMany({
            where: { userId, jobId, status: { in: ['VIEWED', 'SAVED'] } },
            data: { status, notes },
          });
          if (!saved.count)
            throw new ConflictException('This application has progressed. Refresh the tracker.');
        }
        return tx.jobApplication.findUniqueOrThrow({
          where: { userId_jobId: { userId, jobId } },
          include: { job: true },
        });
      });
    }

    return this.prisma.jobApplication.upsert({
      where: {
        userId_jobId: {
          userId,
          jobId: validated.jobId,
        },
      },
      create: {
        userId,
        jobId: validated.jobId,
        status: validated.status ?? 'SAVED',
        notes: validated.notes,
        appliedAt: validated.appliedAt
          ? new Date(validated.appliedAt)
          : validated.status === 'APPLIED'
            ? new Date()
            : null,
      },
      update: {
        ...(validated.status ? { status: validated.status } : {}),
        ...(validated.notes !== undefined ? { notes: validated.notes } : {}),
        ...(validated.appliedAt !== undefined
          ? { appliedAt: validated.appliedAt ? new Date(validated.appliedAt) : null }
          : validated.status === 'APPLIED'
            ? { appliedAt: new Date() }
            : {}),
      },
      include: {
        job: true,
      },
    });
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update tracked application status or notes',
    description: 'Updates application tracking metadata such as status, notes, or appliedAt date.',
  })
  async updateApplication(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() body: UpdateApplicationDto,
  ) {
    const validated = UpdateApplicationSchema.parse(body);

    const existing = await this.prisma.jobApplication.findUnique({
      where: { id },
    });

    if (!existing || existing.userId !== userId) {
      throw new NotFoundException(`Application with ID "${id}" not found`);
    }

    return this.prisma.jobApplication.update({
      where: { id },
      data: {
        ...(validated.status ? { status: validated.status } : {}),
        ...(validated.notes !== undefined ? { notes: validated.notes } : {}),
        ...(validated.appliedAt !== undefined
          ? { appliedAt: validated.appliedAt ? new Date(validated.appliedAt) : null }
          : validated.status === 'APPLIED' && !existing.appliedAt
            ? { appliedAt: new Date() }
            : {}),
      },
      include: {
        job: true,
      },
    });
  }

  @Delete(':id/bookmark')
  async removeBookmark(@CurrentUser('id') userId: string, @Param('id') id: string) {
    const result = await this.prisma.jobApplication.updateMany({
      where: { id, userId, status: 'SAVED' },
      data: { status: 'VIEWED' },
    });
    if (!result.count)
      throw new ConflictException('This bookmark has changed. Refresh the tracker.');
    return { success: true };
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Remove tracked application',
    description: 'Deletes a job application record from candidate tracker.',
  })
  async deleteApplication(@CurrentUser('id') userId: string, @Param('id') id: string) {
    const existing = await this.prisma.jobApplication.findUnique({
      where: { id },
    });

    if (!existing || existing.userId !== userId) {
      throw new NotFoundException(`Application with ID "${id}" not found`);
    }

    await this.prisma.jobApplication.delete({
      where: { id },
    });

    return { success: true };
  }
}
