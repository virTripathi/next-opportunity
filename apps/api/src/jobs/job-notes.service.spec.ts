import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { JobNotesService } from './job-notes.service';

describe('JobNotesService', () => {
  let prisma: any;
  let service: JobNotesService;

  beforeEach(() => {
    prisma = {
      job: { findUnique: jest.fn() },
      jobNote: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };
    service = new JobNotesService(prisma);
  });

  it('lists and creates multiple notes for an accessible job', async () => {
    prisma.job.findUnique.mockResolvedValue({ id: 'job-1', ownerUserId: 'user-1' });
    prisma.jobNote.create.mockResolvedValue({
      id: 'note-1',
      userId: 'user-1',
      jobId: 'job-1',
      content: 'Spoke with recruiter',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prisma.jobNote.findMany.mockResolvedValue([
      { id: 'note-2', userId: 'user-1', jobId: 'job-1', content: 'Second note' },
      { id: 'note-1', userId: 'user-1', jobId: 'job-1', content: 'Spoke with recruiter' },
    ]);

    const created = await service.createNote('job-1', 'user-1', '  Spoke with recruiter  ');
    expect(created.content).toBe('Spoke with recruiter');
    expect(prisma.jobNote.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', jobId: 'job-1', content: 'Spoke with recruiter' },
    });

    const list = await service.listNotes('job-1', 'user-1');
    expect(list).toHaveLength(2);
  });

  it('rejects empty note content', async () => {
    prisma.job.findUnique.mockResolvedValue({ id: 'job-1', ownerUserId: 'user-1' });
    await expect(service.createNote('job-1', 'user-1', '   ')).rejects.toThrow(BadRequestException);
  });

  it('enforces BOLA ownership on private jobs and note edits/deletes', async () => {
    prisma.job.findUnique.mockResolvedValue({ id: 'job-priv', ownerUserId: 'victim' });
    await expect(service.listNotes('job-priv', 'attacker')).rejects.toThrow(ForbiddenException);

    prisma.jobNote.findUnique.mockResolvedValue({
      id: 'note-1',
      userId: 'victim',
      jobId: 'job-1',
      content: 'Private note',
    });
    await expect(service.updateNote('job-1', 'note-1', 'attacker', 'Hijack')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.deleteNote('job-1', 'note-1', 'attacker')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('updates and deletes owned notes cleanly', async () => {
    prisma.jobNote.findUnique.mockResolvedValue({
      id: 'note-1',
      userId: 'user-1',
      jobId: 'job-1',
      content: 'Original',
    });
    prisma.jobNote.update.mockResolvedValue({
      id: 'note-1',
      userId: 'user-1',
      jobId: 'job-1',
      content: 'Updated note',
    });
    prisma.jobNote.delete.mockResolvedValue({ id: 'note-1' });

    const updated = await service.updateNote('job-1', 'note-1', 'user-1', '  Updated note ');
    expect(updated.content).toBe('Updated note');

    const del = await service.deleteNote('job-1', 'note-1', 'user-1');
    expect(del).toEqual({ success: true });
  });
});
