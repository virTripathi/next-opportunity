import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { JobFeedbackController } from './job-feedback.controller';
import { PrismaService } from '../storage/prisma.service';

jest.mock('./slack.util', () => {
  const actual = jest.requireActual('./slack.util');
  return {
    ...actual,
    notifyMissedJob: jest.fn().mockResolvedValue(undefined),
    notifyJobFeedback: jest.fn().mockResolvedValue(undefined),
  };
});

describe('JobFeedbackController', () => {
  let controller: JobFeedbackController;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      job: {
        findUnique: jest.fn(),
      },
      jobFeedback: {
        create: jest.fn(),
      },
      missedJobReport: {
        create: jest.fn(),
        findUnique: jest.fn(),
      },
    };

    const configMock = {
      get: jest.fn((key: string) =>
        key === 'SWITCH_API_KEY' ? 'switch-secret-key-32-chars!' : undefined,
      ),
    } as unknown as ConfigService<any, true>;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [JobFeedbackController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: configMock },
      ],
    }).compile();

    controller = module.get<JobFeedbackController>(JobFeedbackController);
  });

  describe('getFeedbackConfig', () => {
    const originalSlackUrl = process.env.SLACK_WEBHOOK_URL;

    afterEach(() => {
      process.env.SLACK_WEBHOOK_URL = originalSlackUrl;
    });

    it('should return enabled: false when SLACK_WEBHOOK_URL is unset', () => {
      delete process.env.SLACK_WEBHOOK_URL;
      expect(controller.getFeedbackConfig().enabled).toBe(false);
    });

    it('should return enabled: true when SLACK_WEBHOOK_URL is set', () => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/mock/webhook';
      expect(controller.getFeedbackConfig().enabled).toBe(true);
    });
  });

  describe('reportMissedJob & getMissedJobReport', () => {
    const originalSlackUrl = process.env.SLACK_WEBHOOK_URL;

    beforeEach(() => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/mock/webhook';
      prisma.missedJobReport.create.mockResolvedValue({ id: 'report-123' });
    });

    afterEach(() => {
      process.env.SLACK_WEBHOOK_URL = originalSlackUrl;
    });

    it('should throw UnauthorizedException when userId is missing', async () => {
      await expect(
        controller.reportMissedJob({
          url: 'https://careers.example.com/job/42',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw BadRequestException if Slack webhook is not configured', async () => {
      delete process.env.SLACK_WEBHOOK_URL;
      await expect(
        controller.reportMissedJob(
          {
            url: 'https://careers.example.com/job/42',
          },
          'user-123',
        ),
      ).rejects.toThrow(
        'Reporting missed jobs is disabled because Slack integration is not configured',
      );
    });

    it('should log and process missed job report successfully when Slack is configured', async () => {
      const res = await controller.reportMissedJob(
        {
          url: 'https://careers.example.com/job/42',
          title: 'Senior Systems Engineer',
          message: 'Apply button is in an iframe',
          metadata: { reasons: ['No apply button'], confidence: 20 },
        },
        'user-123',
        'tester@example.com',
      );

      expect(res.success).toBe(true);
      expect(res.message).toContain('notified');
    });

    it('should reject invalid url with validation error', async () => {
      await expect(
        controller.reportMissedJob(
          {
            url: 'not-a-valid-url',
          },
          'user-123',
        ),
      ).rejects.toThrow();
    });

    it('exposes GET /jobs/missed-job/:id guarded by Switch API key or admin role', async () => {
      prisma.missedJobReport.findUnique.mockResolvedValue({
        id: 'report-1',
        url: 'https://jobs.acme.com/123',
        domain: 'jobs.acme.com',
        title: 'Backend Engineer',
        message: 'Missed salary',
        domSnapshot: JSON.stringify({
          htmlSnippet: '<main>Hi</main>',
          pageUrl: 'https://jobs.acme.com/123',
        }),
        status: 'REPORTED',
        createdAt: new Date('2026-12-01T00:00:00Z'),
      });

      await expect(controller.getMissedJobReport('report-1', undefined, undefined)).rejects.toThrow(
        UnauthorizedException,
      );

      await expect(
        controller.getMissedJobReport('report-1', 'wrong-key', { id: 'u1', role: 'user' }),
      ).rejects.toThrow(ForbiddenException);

      const report = await controller.getMissedJobReport(
        'report-1',
        'switch-secret-key-32-chars!',
        undefined,
      );
      expect(report.id).toBe('report-1');
      expect(report.domSnapshot).toEqual({
        htmlSnippet: '<main>Hi</main>',
        pageUrl: 'https://jobs.acme.com/123',
      });
    });
  });

  describe('submitJobFeedback', () => {
    const originalSlackUrl = process.env.SLACK_WEBHOOK_URL;

    beforeEach(() => {
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/mock/webhook';
    });

    afterEach(() => {
      process.env.SLACK_WEBHOOK_URL = originalSlackUrl;
    });

    it('should throw BadRequestException if Slack webhook is not configured', async () => {
      delete process.env.SLACK_WEBHOOK_URL;
      await expect(
        controller.submitJobFeedback('user-abc', 'user@example.com', {
          jobId: 'job-123',
          feedback: 'Score too low',
          pageMarkdown: '# Markdown',
        }),
      ).rejects.toThrow('Feedback is disabled because Slack integration is not configured');
    });

    it('should save feedback and domSnapshot when Slack is configured', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-123',
        title: 'Backend Engineer',
        company: 'Stripe',
        canonicalUrl: 'https://stripe.com/jobs/123',
      });
      prisma.jobFeedback.create.mockResolvedValue({ id: 'feedback-2' });

      const res = await controller.submitJobFeedback('user-abc', 'user@example.com', {
        jobId: 'job-123',
        feedback: 'Score was accurate',
        pageMarkdown: '# Backend Engineer at Stripe\n\nJob details...',
        domSnapshot: {
          htmlSnippet: '<main>Job content</main>',
          pageUrl: 'https://stripe.com/jobs/123',
          detectedHeadings: ['Responsibilities'],
          capturedAt: '2026-11-06T00:00:00.000Z',
        },
      });

      expect(res.success).toBe(true);
      expect(prisma.jobFeedback.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'user-abc',
          jobId: 'job-123',
          feedback: 'Score was accurate',
        }),
      });
    });

    it('should throw NotFoundException when jobId does not exist instead of hitting FK error', async () => {
      prisma.job.findUnique.mockResolvedValue(null);

      await expect(
        controller.submitJobFeedback('user-abc', 'user@example.com', {
          jobId: 'missing-job-id',
          feedback: 'Could not rank',
          pageMarkdown: '# Markdown',
        }),
      ).rejects.toThrow('Job with ID "missing-job-id" not found');
      expect(prisma.jobFeedback.create).not.toHaveBeenCalled();
    });

    it('blocks submitJobFeedback when job belongs to a different ownerUserId', async () => {
      prisma.job.findUnique.mockResolvedValue({
        id: 'job-private',
        ownerUserId: 'victim-user',
        title: 'Secret Role',
        company: 'Acme',
        canonicalUrl: 'https://acme.com/jobs/1',
      });

      await expect(
        controller.submitJobFeedback('attacker-user', 'attacker@example.com', {
          jobId: 'job-private',
          feedback: 'Trying to access',
          pageMarkdown: '# Content',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
