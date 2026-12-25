import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { JobNoteRecord } from '@runglane/shared-types';
import { PrismaService } from '../storage/prisma.service';
import { assertJobAccessible } from './job-access.util';

/**
 * Manages user-isolated multi-note feeds per job posting.
 */
@Injectable()
export class JobNotesService {
  constructor(private readonly prisma: PrismaService) {}

  async listNotes(jobId: string, userId: string): Promise<JobNoteRecord[]> {
    const job = await this.prisma.job.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Job with ID "${jobId}" not found`);
    }
    assertJobAccessible(job, userId);

    return this.prisma.jobNote.findMany({
      where: { userId, jobId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createNote(jobId: string, userId: string, content: string): Promise<JobNoteRecord> {
    const job = await this.prisma.job.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Job with ID "${jobId}" not found`);
    }
    assertJobAccessible(job, userId);

    const trimmed = content.trim();
    if (!trimmed) {
      throw new BadRequestException('Note content cannot be empty.');
    }

    return this.prisma.jobNote.create({
      data: {
        userId,
        jobId,
        content: trimmed,
      },
    });
  }

  async updateNote(
    jobId: string,
    noteId: string,
    userId: string,
    content: string,
  ): Promise<JobNoteRecord> {
    const existing = await this.prisma.jobNote.findUnique({ where: { id: noteId } });
    if (!existing || existing.userId !== userId || existing.jobId !== jobId) {
      throw new NotFoundException(`Note with ID "${noteId}" not found`);
    }

    const trimmed = content.trim();
    if (!trimmed) {
      throw new BadRequestException('Note content cannot be empty.');
    }

    return this.prisma.jobNote.update({
      where: { id: noteId },
      data: { content: trimmed },
    });
  }

  async deleteNote(jobId: string, noteId: string, userId: string): Promise<{ success: boolean }> {
    const existing = await this.prisma.jobNote.findUnique({ where: { id: noteId } });
    if (!existing || existing.userId !== userId || existing.jobId !== jobId) {
      throw new NotFoundException(`Note with ID "${noteId}" not found`);
    }

    await this.prisma.jobNote.delete({ where: { id: noteId } });
    return { success: true };
  }
}
