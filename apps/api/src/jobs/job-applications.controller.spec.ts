import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JobApplicationsController } from './job-applications.controller';
import { PrismaService } from '../storage/prisma.service';

describe('JobApplicationsController', () => {
  let controller: JobApplicationsController;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      $transaction: (run: (tx: PrismaService) => Promise<unknown>) => run(prisma),
      job: {
        findUnique: jest.fn(),
      },
      jobApplication: {
        createMany: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [JobApplicationsController],
      providers: [{ provide: PrismaService, useValue: prisma }],
    }).compile();

    controller = module.get<JobApplicationsController>(JobApplicationsController);
  });

  it('should list tracked applications for user', async () => {
    const mockApps = [
      { id: 'app-1', userId: 'user-abc', jobId: 'job-1', status: 'SAVED', job: {} },
    ];
    prisma.jobApplication.findMany.mockResolvedValue(mockApps);

    const res = await controller.getApplications('user-abc', 'SAVED');

    expect(res).toEqual(mockApps);
    expect(prisma.jobApplication.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-abc', status: 'SAVED' },
      include: { job: true },
      orderBy: { updatedAt: 'desc' },
    });
  });

  it('should track application and upsert record', async () => {
    prisma.job.findUnique.mockResolvedValue({ id: 'job-1', title: 'Engineer' });
    prisma.jobApplication.upsert.mockResolvedValue({
      id: 'app-1',
      userId: 'user-abc',
      jobId: 'job-1',
      status: 'APPLIED',
    });

    const res = await controller.trackApplication('user-abc', {
      jobId: 'job-1',
      status: 'APPLIED',
      notes: 'Applied on website',
    });

    expect(res.status).toBe('APPLIED');
    expect(prisma.jobApplication.upsert).toHaveBeenCalled();
  });

  it('supports VIEWED status without downgrading existing APPLIED applications', async () => {
    prisma.job.findUnique.mockResolvedValue({ id: 'job-1', title: 'Engineer' });
    const appliedApp = {
      id: 'app-1',
      userId: 'user-abc',
      jobId: 'job-1',
      status: 'APPLIED',
      appliedAt: new Date('2026-12-01T10:00:00Z'),
      $transaction: (run: (tx: PrismaService) => Promise<unknown>) => run(prisma),
      job: { id: 'job-1', title: 'Engineer' },
    };
    prisma.jobApplication.findUniqueOrThrow.mockResolvedValue(appliedApp);

    const res = await controller.trackApplication('user-abc', {
      jobId: 'job-1',
      status: 'VIEWED' as any,
    });

    expect(res.status).toBe('APPLIED');
    expect(prisma.jobApplication.upsert).not.toHaveBeenCalled();
  });

  it('blocks trackApplication when job belongs to a different ownerUserId', async () => {
    prisma.job.findUnique.mockResolvedValue({
      id: 'job-private',
      ownerUserId: 'victim-user',
    });

    await expect(
      controller.trackApplication('attacker-user', {
        jobId: 'job-private',
        status: 'SAVED',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('throws NotFoundException when updating missing or unowned application', async () => {
    prisma.jobApplication.findUnique.mockResolvedValue(null);

    await expect(
      controller.updateApplication('user-abc', 'missing-app', { status: 'INTERVIEWING' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('should update tracked application status and notes', async () => {
    prisma.jobApplication.findUnique.mockResolvedValue({
      id: 'app-1',
      userId: 'user-abc',
      jobId: 'job-1',
      status: 'SAVED',
    });
    prisma.jobApplication.update.mockResolvedValue({
      id: 'app-1',
      userId: 'user-abc',
      jobId: 'job-1',
      status: 'INTERVIEWING',
    });

    const res = await controller.updateApplication('user-abc', 'app-1', {
      status: 'INTERVIEWING',
      notes: 'Screen call scheduled',
    });

    expect(res.status).toBe('INTERVIEWING');
  });

  it('should delete tracked application', async () => {
    prisma.jobApplication.findUnique.mockResolvedValue({
      id: 'app-1',
      userId: 'user-abc',
    });
    prisma.jobApplication.delete.mockResolvedValue({ id: 'app-1' });

    const res = await controller.deleteApplication('user-abc', 'app-1');

    expect(res.success).toBe(true);
    expect(prisma.jobApplication.delete).toHaveBeenCalledWith({ where: { id: 'app-1' } });
  });

  it('attaches multi-note feed (notesList) when jobNote model is available', async () => {
    prisma.jobNote = {
      findMany: jest.fn().mockResolvedValue([
        { id: 'n2', userId: 'user-abc', jobId: 'job-1', content: 'Latest follow-up' },
        { id: 'n1', userId: 'user-abc', jobId: 'job-1', content: 'Initial note' },
      ]),
    };
    prisma.jobApplication.findMany.mockResolvedValue([
      { id: 'app-1', userId: 'user-abc', jobId: 'job-1', status: 'APPLIED', notes: null, job: {} },
    ]);

    const res = await controller.getApplications('user-abc');
    expect(res[0].notes).toBe('Latest follow-up');
    expect((res[0] as any).notesList).toHaveLength(2);
  });

  it('aggregates score-bucket calibration stats scoped to the current user', async () => {
    prisma.jobApplication.findMany.mockResolvedValue([
      { jobId: 'j1', status: 'INTERVIEWING' },
      { jobId: 'j2', status: 'APPLIED' },
      { jobId: 'j3', status: 'REJECTED' },
      { jobId: 'j4', status: 'SAVED' },
    ]);
    prisma.jobScore = {
      findMany: jest.fn().mockResolvedValue([
        { jobId: 'j1', score: 0.86, rankingVersion: 'gemini-2.5-flash' },
        { jobId: 'j2', score: 0.82, rankingVersion: 'gemini-2.5-flash' },
        { jobId: 'j3', score: 0.55, rankingVersion: 'baseline-2.0' },
      ]),
    };

    const report = await controller.getCalibration('user-abc');
    expect(report.totalTracked).toBe(4);
    expect(report.totalSubmitted).toBe(3);
    expect(report.unscoredCount).toBe(1);
    const highBucket = report.buckets.find((b) => b.bucket === '8.0 - 10.0');
    expect(highBucket).toMatchObject({ total: 2, applied: 1, interviewing: 1, callbackRate: 0.5 });
    const midLowBucket = report.buckets.find((b) => b.bucket === '5.0 - 6.4');
    expect(midLowBucket).toMatchObject({ total: 1, rejected: 1, callbackRate: 0 });
    expect(report.byEngine).toEqual(
      expect.arrayContaining([
        { engine: 'ai', total: 2, applied: 2, callbacks: 1 },
        { engine: 'heuristic', total: 1, applied: 1, callbacks: 0 },
      ]),
    );
  });
});
