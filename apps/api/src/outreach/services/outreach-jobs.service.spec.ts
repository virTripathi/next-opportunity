import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpClientError } from '../../common/http/http-client.service';
import * as slackUtil from '../../jobs/slack.util';
import { OutreachJobsService } from './outreach-jobs.service';
import { ApplicationEmailParser } from '../parsers/application-email.parser';
import { LinkedInEmailParser } from '../parsers/linkedin-email.parser';
import { OutreachDraftGenerator } from '../engine/outreach-draft.generator';
import { PeopleSearchUrlBuilder } from '../engine/people-search-url.builder';
import { NetworkConnectionsService } from './network-connections.service';
import { OutreachService } from './outreach.service';

describe('OutreachJobsService', () => {
  const mockPrisma: any = {
    gmailSyncState: { findUnique: jest.fn(), upsert: jest.fn() },
    gmailProcessedMessage: { findUnique: jest.fn(), create: jest.fn() },
    job: { upsert: jest.fn() },
    jobApplication: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    outreachCampaign: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    outreachTarget: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      upsert: jest.fn(),
    },
    networkConnection: {
      upsert: jest.fn(),
      findMany: jest.fn(),
    },
    userProfile: { findUnique: jest.fn() },
  };

  const mockConfig = {
    get: jest.fn((key: string) => {
      if (key === 'RANKING_PROVIDER') return 'baseline';
      if (key === 'OUTREACH_DAILY_BATCH_LIMIT') return 15;
      if (key === 'OUTREACH_TIMEZONE') return 'UTC';
      return undefined;
    }),
  } as unknown as ConfigService<any, true>;

  const mockGmailOAuth: any = {
    getConnectionStatus: jest.fn(),
    getValidAccessToken: jest.fn(),
  };

  const mockGmailClient: any = {
    listMessages: jest.fn(),
    getMessage: jest.fn(),
  };

  let jobsService: OutreachJobsService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.userProfile.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Alex',
      headline: 'Backend Engineer',
      bio: null,
      skills: '["Node.js"]',
      user: { documents: [], experiences: [] },
    });

    mockPrisma.networkConnection.upsert.mockResolvedValue({
      id: 'conn-1',
      userId: 'user-1',
      platform: 'linkedin',
      profileUrl: 'https://www.linkedin.com/in/manish-sharma',
      externalHandle: 'manish-sharma',
      fullName: 'Manish Sharma',
      headline: 'Software Engineer at Stripe',
      company: 'Stripe',
      lastSeenAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockPrisma.networkConnection.findMany.mockResolvedValue([]);

    const appParser = new ApplicationEmailParser(mockConfig);
    const liParser = new LinkedInEmailParser(mockConfig);
    const draftGen = new OutreachDraftGenerator(mockPrisma, mockConfig);
    const networkConnections = new NetworkConnectionsService(mockPrisma);
    const outreachSvc = new OutreachService(
      mockPrisma,
      new PeopleSearchUrlBuilder(),
      draftGen,
      mockGmailOAuth,
      networkConnections,
    );

    jobsService = new OutreachJobsService(
      mockPrisma,
      mockConfig,
      mockGmailOAuth,
      mockGmailClient,
      appParser,
      liParser,
      draftGen,
      outreachSvc,
      networkConnections,
    );
  });

  it('fails truthfully on evening sync when Gmail is not connected', async () => {
    mockGmailOAuth.getConnectionStatus.mockResolvedValue({ connected: false, email: null });

    await expect(jobsService.runEveningSync('user-1')).rejects.toThrow(BadRequestException);
    expect(mockPrisma.gmailSyncState.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ lastEveningStatus: 'failed' }),
      }),
    );
  });

  it('uses company fallback in Job 2 to move unrecorded Slack-sent contacts straight to CONNECTED', async () => {
    mockGmailOAuth.getConnectionStatus.mockResolvedValue({
      connected: true,
      email: 'alex@gmail.com',
    });
    mockGmailOAuth.getValidAccessToken.mockResolvedValue('ya29.token');
    mockGmailClient.listMessages.mockResolvedValue([{ id: 'gm-1', threadId: 'thr-1' }]);
    mockGmailClient.getMessage.mockResolvedValue({
      id: 'gm-1',
      threadId: 'thr-1',
      from: 'LinkedIn <invitations@linkedin.com>',
      to: 'alex@gmail.com',
      subject: 'Manish Sharma accepted your invitation',
      snippet: 'Manish Sharma Software Engineer at Stripe',
      textBody: 'Manish Sharma\nSoftware Engineer at Stripe',
      links: ['https://www.linkedin.com/in/manish-sharma'],
      receivedAt: new Date('2026-11-29T17:00:00Z'),
      labelIds: ['INBOX'],
    });
    mockPrisma.gmailProcessedMessage.findUnique.mockResolvedValue(null);
    mockPrisma.outreachTarget.findFirst.mockResolvedValue(null);
    mockPrisma.jobApplication.findMany.mockResolvedValue([
      {
        id: 'app-1',
        status: 'APPLIED',
        job: {
          id: 'job-1',
          company: 'Stripe',
          title: 'Backend Engineer',
          sourceJobId: 'REQ-101',
          canonicalUrl: 'https://stripe.com/jobs/101',
        },
        outreachCampaign: { id: 'camp-1' },
      },
    ]);
    mockPrisma.outreachTarget.upsert.mockResolvedValue({ id: 'target-99' });
    mockPrisma.outreachTarget.findMany.mockResolvedValue([]);

    const result = await jobsService.runEveningSync('user-1');

    expect(result.processedEmails).toBe(1);
    expect(result.createdOrUpdated).toBe(1);
    expect(mockPrisma.outreachTarget.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          fullName: 'Manish Sharma',
          status: 'CONNECTED',
          matchConfidence: 'company_fallback',
          jobApplicationId: 'app-1',
        }),
      }),
    );
    expect(mockPrisma.networkConnection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          profileUrl: 'https://www.linkedin.com/in/manish-sharma',
          fullName: 'Manish Sharma',
          company: 'Stripe',
        }),
      }),
    );
  });

  it('skips shared global Slack webhook alerts in pro multi-user edition', async () => {
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/T00/B00/SECRET';
    const slackSpy = jest.spyOn(slackUtil, 'sendSlackAlert').mockResolvedValue(undefined);
    (mockConfig.get as jest.Mock).mockImplementation((key: string) => {
      if (key === 'APP_EDITION') return 'pro';
      if (key === 'RANKING_PROVIDER') return 'baseline';
      if (key === 'OUTREACH_DAILY_BATCH_LIMIT') return 15;
      if (key === 'OUTREACH_TIMEZONE') return 'UTC';
      return undefined;
    });

    mockGmailOAuth.getConnectionStatus.mockResolvedValue({ connected: false, email: null });
    mockPrisma.jobApplication.findMany.mockResolvedValue([]);
    mockPrisma.outreachCampaign.findMany.mockResolvedValue([
      {
        id: 'camp-1',
        searchUrlsJson: JSON.stringify({ linkedin: { engineer: 'https://linkedin.com' } }),
        genericConnectDraft: 'Hello',
        jobApplication: { job: { company: 'Stripe', title: 'Engineer' } },
      },
    ]);

    await jobsService.runMorningIntake('user-1');

    expect(slackSpy).not.toHaveBeenCalled();
    slackSpy.mockRestore();
    delete process.env.SLACK_WEBHOOK_URL;
  });

  it('sanitizes raw Gmail 403 API JSON into a clean error and throws HTTP 500 on runEveningSync failure', async () => {
    mockGmailOAuth.getConnectionStatus.mockResolvedValue({
      connected: true,
      email: 'virat@example.com',
    });
    mockGmailOAuth.getValidAccessToken.mockResolvedValue('access-token-123');

    const rawBody = JSON.stringify({
      error: {
        code: 403,
        message: 'Gmail API has not been used in project 959376411702 before or it is disabled.',
        errors: [{ reason: 'accessNotConfigured', message: 'disabled' }],
        status: 'PERMISSION_DENIED',
      },
    });
    mockGmailClient.listMessages.mockRejectedValue(
      new HttpClientError(
        `[Gmail-API] request failed with status 403: ${rawBody}`,
        403,
        'Forbidden',
        rawBody,
      ),
    );

    await expect(jobsService.runEveningSync('user-1')).rejects.toThrow(
      InternalServerErrorException,
    );

    expect(mockPrisma.gmailSyncState.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          lastEveningStatus: 'failed',
          lastEveningError: expect.stringContaining('Gmail API is not enabled'),
        }),
      }),
    );

    const savedError = mockPrisma.gmailSyncState.upsert.mock.calls[0][0].update.lastEveningError;
    expect(savedError).not.toContain('{"error"');
    expect(savedError).not.toContain('{ "error"');
  });

  it('continues processing remaining morning inbox messages when one malformed email fails LLM parsing', async () => {
    const llmConfig = {
      get: jest.fn((key: string) => {
        if (key === 'RANKING_PROVIDER') return 'gemini';
        if (key === 'OUTREACH_DAILY_BATCH_LIMIT') return 15;
        if (key === 'OUTREACH_TIMEZONE') return 'UTC';
        return undefined;
      }),
    } as unknown as ConfigService<any, true>;

    const mockHarness: any = {
      generateStructured: jest
        .fn()
        .mockRejectedValueOnce(new Error('Malformed JSON from model'))
        .mockResolvedValueOnce({
          category: 'application_confirmation',
          company: 'Datadog',
          roleTitle: 'Staff Engineer',
          externalJobId: 'REQ-55',
          jobUrl: 'https://datadog.com/jobs/55',
        }),
    };

    const appParser = new ApplicationEmailParser(llmConfig, mockHarness);
    const liParser = new LinkedInEmailParser(llmConfig, mockHarness);
    const draftGen = new OutreachDraftGenerator(mockPrisma, llmConfig);
    const networkConnections = new NetworkConnectionsService(mockPrisma);
    const outreachSvc = new OutreachService(
      mockPrisma,
      new PeopleSearchUrlBuilder(),
      draftGen,
      mockGmailOAuth,
      networkConnections,
    );

    const svc = new OutreachJobsService(
      mockPrisma,
      llmConfig,
      mockGmailOAuth,
      mockGmailClient,
      appParser,
      liParser,
      draftGen,
      outreachSvc,
      networkConnections,
    );

    mockGmailOAuth.getConnectionStatus.mockResolvedValue({
      connected: true,
      email: 'alex@gmail.com',
    });
    mockGmailOAuth.getValidAccessToken.mockResolvedValue('ya29.token');
    mockGmailClient.listMessages.mockResolvedValue([
      { id: 'bad-msg', threadId: 't1' },
      { id: 'good-msg', threadId: 't2' },
    ]);
    mockGmailClient.getMessage
      .mockResolvedValueOnce({
        id: 'bad-msg',
        threadId: 't1',
        from: 'recruiting@unknown.test',
        to: 'alex@gmail.com',
        subject: 'Update on your application',
        snippet: 'Application status',
        textBody: 'Corrupt MIME body',
        links: [],
        receivedAt: new Date('2026-12-01T10:00:00Z'),
        labelIds: ['INBOX'],
      })
      .mockResolvedValueOnce({
        id: 'good-msg',
        threadId: 't2',
        from: 'talent@datadog.com',
        to: 'alex@gmail.com',
        subject: 'Thank you for applying to Staff Engineer at Datadog',
        snippet: 'Received application',
        textBody: 'We received your application.',
        links: ['https://datadog.com/jobs/55'],
        receivedAt: new Date('2026-12-01T10:05:00Z'),
        labelIds: ['INBOX'],
      });
    mockPrisma.gmailProcessedMessage.findUnique.mockResolvedValue(null);
    mockPrisma.job.upsert.mockResolvedValue({ id: 'job-dd-1' });
    mockPrisma.jobApplication.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 'app-dd-1',
      userId: 'user-1',
      jobId: 'job-dd-1',
      status: 'APPLIED',
      appliedAt: new Date('2026-12-01T10:05:00Z'),
      job: {
        id: 'job-dd-1',
        company: 'Datadog',
        title: 'Staff Engineer',
        sourceJobId: 'REQ-55',
        canonicalUrl: 'https://datadog.com/jobs/55',
      },
    });
    mockPrisma.jobApplication.create.mockResolvedValue({ id: 'app-dd-1', jobId: 'job-dd-1' });
    mockPrisma.outreachCampaign.findUnique.mockResolvedValue(null);
    mockPrisma.outreachCampaign.create.mockResolvedValue({ id: 'camp-dd-1' });
    mockPrisma.jobApplication.findMany.mockResolvedValue([]);
    mockPrisma.outreachCampaign.findMany.mockResolvedValue([]);

    const result = await svc.runMorningIntake('user-1');

    expect(result.processedEmails).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('Email bad-msg');
    expect(mockPrisma.gmailProcessedMessage.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.gmailSyncState.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          lastMorningStatus: 'partial',
        }),
      }),
    );
  });

  it('avoids synthetic profileUrl collisions and cross-company normalizedName mismatches on acceptance', async () => {
    mockGmailOAuth.getConnectionStatus.mockResolvedValue({
      connected: true,
      email: 'alex@gmail.com',
    });
    mockGmailOAuth.getValidAccessToken.mockResolvedValue('ya29.token');
    mockGmailClient.listMessages.mockResolvedValue([
      { id: 'gm-a', threadId: 't-a' },
      { id: 'gm-b', threadId: 't-b' },
    ]);
    mockGmailClient.getMessage
      .mockResolvedValueOnce({
        id: 'gm-a',
        threadId: 't-a',
        from: 'LinkedIn <invitations@linkedin.com>',
        to: 'alex@gmail.com',
        subject: 'Alex Kim accepted your invitation',
        snippet: 'Alex Kim Engineer at Stripe',
        textBody: 'Alex Kim\nEngineer at Stripe',
        links: [],
        receivedAt: new Date('2026-12-01T10:00:00Z'),
        labelIds: ['INBOX'],
      })
      .mockResolvedValueOnce({
        id: 'gm-b',
        threadId: 't-b',
        from: 'LinkedIn <invitations@linkedin.com>',
        to: 'alex@gmail.com',
        subject: 'Alex Kim accepted your invitation',
        snippet: 'Alex Kim PM at Google',
        textBody: 'Alex Kim\nPM at Google',
        links: [],
        receivedAt: new Date('2026-12-01T11:00:00Z'),
        labelIds: ['INBOX'],
      });
    mockPrisma.gmailProcessedMessage.findUnique.mockResolvedValue(null);
    // Simulate existing target for Alex Kim at Datadog (DIFFERENT company)
    mockPrisma.outreachTarget.findMany.mockResolvedValue([
      {
        id: 'target-datadog',
        userId: 'user-1',
        platform: 'linkedin',
        status: 'CONNECT_SENT',
        fullName: 'Alex Kim',
        normalizedName: 'alex kim',
        company: 'Datadog',
        profileUrl: 'https://www.linkedin.com/in/alex-kim-datadog',
        externalHandle: 'alex-kim-datadog',
        jobApplication: { job: { company: 'Datadog', title: 'SRE' } },
      },
    ]);
    mockPrisma.outreachTarget.findFirst.mockResolvedValue(null);
    mockPrisma.jobApplication.findMany.mockResolvedValue([]);
    let upsertSeq = 0;
    mockPrisma.outreachTarget.upsert.mockImplementation(async () => ({
      id: `target-${++upsertSeq}`,
    }));

    await jobsService.runEveningSync('user-1');

    // Neither Stripe nor Google acceptance may hijack the Datadog Alex Kim target
    expect(mockPrisma.outreachTarget.update).not.toHaveBeenCalled();
    // Both synthetic URLs must be distinct (no collision overwriting userId_profileUrl)
    const urls = mockPrisma.outreachTarget.upsert.mock.calls.map(
      (c: any) => c[0].where.userId_profileUrl.profileUrl,
    );
    expect(urls).toHaveLength(2);
    expect(urls[0]).not.toBe(urls[1]);
  });
});
