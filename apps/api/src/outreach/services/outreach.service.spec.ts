import { ConfigService } from '@nestjs/config';
import { PeopleSearchUrlBuilder } from '../engine/people-search-url.builder';
import { OutreachDraftGenerator } from '../engine/outreach-draft.generator';
import { NetworkConnectionsService } from './network-connections.service';
import { OutreachService } from './outreach.service';

describe('OutreachService', () => {
  const mockPrisma: any = {
    outreachTarget: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
    },
    jobApplication: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    outreachCampaign: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
    },
    gmailSyncState: {
      findUnique: jest.fn(),
    },
    networkConnection: {
      upsert: jest.fn(),
      findMany: jest.fn(),
    },
    userProfile: {
      findUnique: jest.fn(),
    },
  };

  const mockConfig = {
    get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'baseline' : undefined)),
  } as unknown as ConfigService<any, true>;

  const urlBuilder = new PeopleSearchUrlBuilder();
  const draftGenerator = new OutreachDraftGenerator(mockPrisma, mockConfig);
  const networkConnections = new NetworkConnectionsService(mockPrisma);
  const mockGmailOAuth: any = {
    getConnectionStatus: jest.fn().mockResolvedValue({ connected: false, email: null }),
  };

  let service: OutreachService;

  beforeEach(() => {
    jest.clearAllMocks();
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
    mockPrisma.userProfile.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Alex Rivera',
      headline: 'Senior Backend Engineer',
      bio: null,
      skills: JSON.stringify([{ name: 'TypeScript' }, { name: 'Distributed Systems' }]),
      user: {
        documents: [
          {
            webViewUrl: 'https://drive.google.com/file/d/cv-1/view',
            extractedText: 'Built scalable billing pipelines.',
          },
        ],
        experiences: [{ notes: 'Scaled payment APIs', summary: null }],
      },
    });
    service = new OutreachService(
      mockPrisma,
      urlBuilder,
      draftGenerator,
      mockGmailOAuth,
      networkConnections,
    );
  });

  it('auto-promotes CONNECT_SENT target to CONNECTED when visiting a 1st-degree LinkedIn profile', async () => {
    const existingTarget = {
      id: 'target-1',
      userId: 'user-1',
      campaignId: 'camp-1',
      jobApplicationId: 'app-1',
      platform: 'linkedin',
      profileUrl: 'https://www.linkedin.com/in/manish-sharma',
      externalHandle: 'manish-sharma',
      fullName: 'Manish Sharma',
      normalizedName: 'manish sharma',
      headline: 'Software Engineer at Stripe',
      company: 'Stripe',
      roleTitle: 'Backend Engineer',
      persona: 'engineer',
      email: null,
      status: 'CONNECT_SENT',
      matchConfidence: 'exact',
      connectNoteDraft: 'Hi Manish...',
      xOutreachDraft: null,
      referralDraft: null,
      gmailThreadId: null,
      lastError: null,
      connectSentAt: new Date('2026-11-28T10:00:00Z'),
      connectedAt: null,
      referralNotifiedAt: null,
      referralSentAt: null,
      repliedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      jobApplication: {
        id: 'app-1',
        status: 'APPLIED',
        appliedAt: new Date('2026-11-28T08:00:00Z'),
        job: {
          id: 'job-1',
          sourceId: 'gmail',
          sourceJobId: 'REQ-99',
          ownerUserId: 'user-1',
          deduplicationKey: 'k1',
          canonicalUrl: 'https://stripe.com/jobs/99',
          applyUrl: 'https://stripe.com/jobs/99',
          rawSalary: null,
          company: 'Stripe',
          title: 'Backend Engineer',
          description: null,
          location: null,
          workMode: null,
          employmentType: null,
          seniority: null,
          postedAt: null,
          firstSeenAt: new Date(),
          lastSeenAt: new Date(),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
    };

    mockPrisma.outreachTarget.findFirst.mockResolvedValue(existingTarget);
    mockPrisma.outreachTarget.update.mockImplementation(async ({ data }: any) => ({
      ...existingTarget,
      ...data,
    }));
    mockPrisma.jobApplication.findMany.mockResolvedValue([existingTarget.jobApplication]);

    const res = await service.resolveProfile('user-1', {
      profileUrl: 'https://www.linkedin.com/in/manish-sharma/',
      platform: 'linkedin',
      connectionDegree: '1st',
      hasMessageButton: true,
      hasConnectButton: false,
    });

    expect(res.autoPromotedFromFirstDegree).toBe(true);
    expect(res.target?.status).toBe('CONNECTED');
    expect(res.suggestedAction).toBe('referral_message');
    expect(res.suggestedDraft).toContain('Backend Engineer');
    expect(res.suggestedDraft).toContain('REQ-99');
    expect(res.suggestedDraft).toContain('https://drive.google.com/file/d/cv-1/view');
  });

  it('matches new profile company against applied roles and enforces <= 300 chars connect note', async () => {
    mockPrisma.outreachTarget.findFirst.mockResolvedValue(null);
    mockPrisma.jobApplication.findMany.mockResolvedValue([
      {
        id: 'app-1',
        appliedAt: new Date('2026-11-29T08:00:00Z'),
        job: {
          id: 'job-1',
          company: 'Stripe Inc.',
          title: 'Senior Distributed Systems Engineer',
          canonicalUrl: 'https://stripe.com/jobs/123',
          sourceJobId: 'JR-123',
        },
        outreachCampaign: {
          id: 'camp-1',
          genericConnectDraft:
            'Hi, I applied for Senior Distributed Systems Engineer (JR-123) at Stripe. With background in TypeScript and distributed systems, I would love to connect!',
          genericXDraft: 'Hi, applied for Senior Distributed Systems Engineer at Stripe.',
        },
      },
    ]);

    const res = await service.resolveProfile('user-1', {
      profileUrl: 'https://www.linkedin.com/in/jane-doe',
      platform: 'linkedin',
      fullName: 'Jane Doe',
      company: 'Stripe',
      connectionDegree: '2nd',
      hasConnectButton: true,
    });

    expect(res.suggestedAction).toBe('connect_note');
    expect(res.matchedApplications).toHaveLength(1);
    expect(res.suggestedDraft).toBeTruthy();
    expect(res.suggestedDraft!.startsWith('Hi Jane,')).toBe(true);
    expect(res.suggestedDraft!.length).toBeLessThanOrEqual(300);
    expect(mockPrisma.networkConnection.upsert).not.toHaveBeenCalled();
  });

  it('automatically caches visited 1st-degree profiles into NetworkConnection even without active applications', async () => {
    mockPrisma.outreachTarget.findFirst.mockResolvedValue(null);
    mockPrisma.jobApplication.findMany.mockResolvedValue([]);

    const res = await service.resolveProfile('user-1', {
      profileUrl: 'https://www.linkedin.com/in/priya-nair/',
      platform: 'linkedin',
      fullName: 'Priya Nair',
      headline: 'Staff Engineer at Datadog',
      company: 'Datadog',
      connectionDegree: '1st',
      hasMessageButton: true,
      hasConnectButton: false,
    });

    expect(res.savedAsConnection).toBe(true);
    expect(mockPrisma.networkConnection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          userId: 'user-1',
          profileUrl: 'https://www.linkedin.com/in/priya-nair',
          fullName: 'Priya Nair',
          company: 'Datadog',
          normalizedCompany: 'datadog',
        }),
      }),
    );
  });

  it('does not write DB records or invoke LLM when resolveProfile runs with persist=false (GET /outreach/resolve)', async () => {
    mockPrisma.outreachTarget.findFirst.mockResolvedValue({
      id: 'target-ro-1',
      userId: 'user-1',
      platform: 'linkedin',
      profileUrl: 'https://www.linkedin.com/in/manish-sharma',
      externalHandle: 'manish-sharma',
      fullName: 'Manish Sharma',
      normalizedName: 'manish sharma',
      headline: 'Senior Engineer',
      company: 'Stripe',
      jobApplicationId: 'app-1',
      campaignId: 'camp-1',
      persona: 'engineer',
      status: 'CONNECT_SENT',
      connectionDegree: '1st',
      matchConfidence: 'exact',
      connectNoteDraft: 'Hi Manish',
      xOutreachDraft: null,
      referralDraft: null,
      connectSentAt: new Date(),
      connectedAt: null,
      referralSentAt: null,
      repliedAt: null,
      lastActionAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      jobApplication: {
        id: 'app-1',
        appliedAt: new Date(),
        job: {
          id: 'job-1',
          company: 'Stripe',
          title: 'Backend Engineer',
          canonicalUrl: 'https://stripe.com/jobs/99',
          sourceJobId: 'REQ-99',
        },
        outreachCampaign: null,
      },
    });
    mockPrisma.jobApplication.findMany.mockResolvedValue([]);

    const generateSpy = jest.spyOn(draftGenerator, 'generateReferralDraft');

    const res = await service.resolveProfile(
      'user-1',
      {
        profileUrl: 'https://www.linkedin.com/in/manish-sharma/',
        platform: 'linkedin',
        connectionDegree: '1st',
        hasMessageButton: true,
        hasConnectButton: false,
      },
      { persist: false },
    );

    expect(res.autoPromotedFromFirstDegree).toBe(false);
    expect(res.savedAsConnection).toBe(false);
    expect(mockPrisma.networkConnection.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.outreachTarget.update).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it('attaches matching knownConnections to morning campaigns in getQueue()', async () => {
    mockPrisma.gmailSyncState.findUnique.mockResolvedValue(null);
    mockPrisma.outreachTarget.findMany.mockResolvedValue([]);
    mockPrisma.networkConnection.findMany.mockResolvedValue([
      {
        id: 'conn-1',
        userId: 'user-1',
        platform: 'linkedin',
        profileUrl: 'https://www.linkedin.com/in/priya-nair',
        externalHandle: 'priya-nair',
        fullName: 'Priya Nair',
        headline: 'Staff Engineer at Datadog',
        company: 'Datadog',
        lastSeenAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    mockPrisma.outreachCampaign.findMany.mockResolvedValue([
      {
        id: 'camp-1',
        userId: 'user-1',
        jobApplicationId: 'app-1',
        externalJobId: null,
        searchUrlsJson: '{}',
        genericConnectDraft: 'Hi',
        genericXDraft: null,
        batchDate: '2026-11-29',
        notifiedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        _count: { targets: 0 },
        jobApplication: {
          id: 'app-1',
          status: 'APPLIED',
          job: {
            id: 'job-1',
            sourceId: 'gmail',
            sourceJobId: null,
            ownerUserId: 'user-1',
            deduplicationKey: 'k1',
            canonicalUrl: 'https://datadog.com/jobs/1',
            applyUrl: null,
            rawSalary: null,
            company: 'Datadog Inc.',
            title: 'Senior Backend Engineer',
            description: null,
            location: null,
            workMode: null,
            employmentType: null,
            seniority: null,
            postedAt: null,
            firstSeenAt: new Date(),
            lastSeenAt: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
      },
    ]);

    const queue = await service.getQueue('user-1');

    expect(mockPrisma.outreachCampaign.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', jobApplication: { status: 'APPLIED' } },
        take: 30,
      }),
    );
    expect(queue.connections).toHaveLength(1);
    expect(queue.morningCampaigns).toHaveLength(1);
    expect(queue.morningCampaigns[0].knownConnections).toHaveLength(1);
    expect(queue.morningCampaigns[0].knownConnections?.[0].fullName).toBe('Priya Nair');
  });

  it('normalizes legacy raw Gmail 403 JSON in syncState when connected and clears stale errors when disconnected', async () => {
    mockPrisma.outreachCampaign.findMany.mockResolvedValue([]);
    mockPrisma.outreachTarget.findMany.mockResolvedValue([]);
    mockPrisma.networkConnection.findMany.mockResolvedValue([]);
    mockPrisma.gmailSyncState.findUnique.mockResolvedValue({
      userId: 'user-1',
      lastMorningRunAt: null,
      lastEveningRunAt: new Date('2026-12-06T02:00:17.000Z'),
      lastMorningStatus: 'idle',
      lastEveningStatus: 'failed',
      lastMorningError: null,
      lastEveningError:
        '[Gmail-API] request failed with status 403: { "error": { "code": 403, "message": "Gmail API has not been used in project 959376411702 before or it is disabled.", "status": "PERMISSION_DENIED", "details": [ { "@ty',
      lastSyncedEmailAt: null,
      updatedAt: new Date(),
    });

    mockGmailOAuth.getConnectionStatus.mockResolvedValue({
      connected: true,
      email: 'virat@example.com',
    });
    const connectedQueue = await service.getQueue('user-1');
    expect(connectedQueue.syncState?.lastEveningError).toContain('Gmail API is not enabled');
    expect(connectedQueue.syncState?.lastEveningError).not.toContain('{ "error"');

    mockGmailOAuth.getConnectionStatus.mockResolvedValue({
      connected: false,
      email: null,
    });
    const disconnectedQueue = await service.getQueue('user-1');
    expect(disconnectedQueue.syncState?.lastEveningError).toBeNull();
    expect(disconnectedQueue.syncState?.lastMorningError).toBeNull();
  });
});
