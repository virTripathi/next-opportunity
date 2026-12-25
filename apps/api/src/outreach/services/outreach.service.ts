import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  BindOutreachTargetRequest,
  ConnectionDegree,
  MatchedApplicationOption,
  OutreachCampaignRecord,
  OutreachMatchConfidence,
  OutreachPersona,
  OutreachPlatform,
  OutreachQueueResponse,
  OutreachTargetRecord,
  OutreachTargetStatus,
  ResolveProfileResponse,
  SearchUrlsByPlatform,
  UpdateOutreachTargetRequest,
} from '@runglane/shared-types';
import { PrismaService } from '../../storage/prisma.service';
import { formatGoogleUpstreamError } from '../../common/http/google-error.util';
import { toJobRecord } from '../../jobs/job-deduplication';
import { PeopleSearchUrlBuilder } from '../engine/people-search-url.builder';
import {
  LINKEDIN_CONNECT_NOTE_MAX_CHARS,
  OutreachDraftGenerator,
} from '../engine/outreach-draft.generator';
import { GmailOAuthService } from './gmail-oauth.service';
import { companiesMatch, NetworkConnectionsService } from './network-connections.service';

export function normalizeProfileUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/^m\./, '');
    const normalizedHost = host === 'twitter.com' ? 'x.com' : host;
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
    return `https://${normalizedHost === 'linkedin.com' ? 'www.linkedin.com' : normalizedHost}${cleanPath}`;
  } catch {
    return rawUrl.trim().replace(/\/+$/, '');
  }
}

export function extractExternalHandle(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (host.includes('linkedin.com') && parts[0] === 'in' && parts[1]) {
      return parts[1].toLowerCase();
    }
    if ((host.includes('x.com') || host.includes('twitter.com')) && parts[0]) {
      return parts[0].toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizePersonName(name: string): string {
  return (name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(phd|mba|md|jr|sr|ii|iii)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

@Injectable()
export class OutreachService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly urlBuilder: PeopleSearchUrlBuilder,
    private readonly draftGenerator: OutreachDraftGenerator,
    private readonly gmailOAuth: GmailOAuthService,
    private readonly networkConnections: NetworkConnectionsService,
    @Optional() private readonly config?: ConfigService<AppConfig, true>,
  ) {}

  async setOpenAiConsent(userId: string, allowed: boolean) {
    if (allowed && !this.config?.get('OPENAI_FALLBACK_ENABLED', { infer: true })) {
      throw new BadRequestException('OpenAI fallback is disabled.');
    }
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { outreachOpenAiConsentAt: allowed ? new Date() : null },
      select: { outreachOpenAiConsentAt: true },
    });
    return { allowed: Boolean(user.outreachOpenAiConsentAt) };
  }

  async getQueue(userId: string): Promise<OutreachQueueResponse> {
    const [gmailStatus, syncState, campaigns, targets, connections, consent] = await Promise.all([
      this.gmailOAuth.getConnectionStatus(userId),
      this.prisma.gmailSyncState.findUnique({ where: { userId } }),
      this.prisma.outreachCampaign.findMany({
        where: { userId, jobApplication: { status: 'APPLIED' } },
        include: {
          jobApplication: { include: { job: true } },
          _count: { select: { targets: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.outreachTarget.findMany({
        where: { userId },
        include: {
          jobApplication: { include: { job: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.networkConnections.listForUser(userId),
      this.config?.get('OPENAI_FALLBACK_ENABLED', { infer: true })
        ? this.prisma.user.findUniqueOrThrow({
            where: { id: userId },
            select: { outreachOpenAiConsentAt: true },
          })
        : undefined,
    ]);

    const mappedCampaigns = campaigns
      .filter((c) => c.jobApplication.status === 'APPLIED')
      .map((c) => ({
        ...this.toCampaignRecord(c),
        knownConnections: this.networkConnections.filterMatchingCompany(
          connections,
          c.jobApplication.job.company,
        ),
      }));

    const mappedTargets = targets.map((t) => this.toTargetRecord(t));

    return {
      outreachOpenAiAllowed: consent ? Boolean(consent.outreachOpenAiConsentAt) : undefined,
      gmailConnected: gmailStatus.connected,
      gmailEmail: gmailStatus.email,
      syncState: syncState
        ? {
            lastMorningRunAt: syncState.lastMorningRunAt,
            lastEveningRunAt: syncState.lastEveningRunAt,
            lastMorningStatus: gmailStatus.connected ? syncState.lastMorningStatus : 'idle',
            lastEveningStatus: gmailStatus.connected ? syncState.lastEveningStatus : 'idle',
            lastMorningError:
              gmailStatus.connected && syncState.lastMorningError
                ? formatGoogleUpstreamError(syncState.lastMorningError, 'Gmail')
                : null,
            lastEveningError:
              gmailStatus.connected && syncState.lastEveningError
                ? formatGoogleUpstreamError(syncState.lastEveningError, 'Gmail')
                : null,
            lastSyncedEmailAt: syncState.lastSyncedEmailAt,
            updatedAt: syncState.updatedAt,
          }
        : null,
      morningCampaigns: mappedCampaigns,
      readyForReferral: mappedTargets.filter(
        (t) => t.status === 'CONNECTED' && t.matchConfidence !== 'needs_review',
      ),
      needsReview: mappedTargets.filter((t) => t.matchConfidence === 'needs_review'),
      targets: mappedTargets,
      connections,
    };
  }

  async resolveProfile(
    userId: string,
    input: {
      profileUrl: string;
      platform?: 'linkedin' | 'x';
      fullName?: string;
      headline?: string;
      company?: string;
      connectionDegree?: ConnectionDegree;
      hasConnectButton?: boolean;
      hasMessageButton?: boolean;
    },
    options: { persist?: boolean } = {},
  ): Promise<ResolveProfileResponse> {
    const persist = options.persist !== false;
    const canonicalUrl = normalizeProfileUrl(input.profileUrl);
    const handle = extractExternalHandle(canonicalUrl);
    const platform: 'linkedin' | 'x' =
      input.platform ?? (canonicalUrl.includes('x.com') ? 'x' : 'linkedin');

    const isFirstDegree =
      input.connectionDegree === '1st' ||
      Boolean(input.hasMessageButton && input.hasConnectButton === false);

    let existing = await this.prisma.outreachTarget.findFirst({
      where: {
        userId,
        OR: [
          { profileUrl: canonicalUrl },
          ...(handle ? [{ platform, externalHandle: handle }] : []),
        ],
      },
      include: { jobApplication: { include: { job: true } } },
    });

    let savedAsConnection = false;
    const resolvedFullName = (input.fullName || existing?.fullName || '').trim();
    if (persist && isFirstDegree && resolvedFullName) {
      await this.networkConnections.upsertFromProfile(userId, {
        platform,
        profileUrl: canonicalUrl,
        externalHandle: handle,
        fullName: resolvedFullName,
        normalizedName: normalizePersonName(resolvedFullName),
        headline: input.headline ?? existing?.headline ?? null,
        company: input.company ?? existing?.company ?? null,
      });
      savedAsConnection = true;
    }

    let autoPromotedFromFirstDegree = false;

    // Auto-promote CONNECT_SENT -> CONNECTED when user visits a 1st-degree LinkedIn profile
    if (persist && existing && isFirstDegree && existing.status === 'CONNECT_SENT') {
      const referralDraft =
        existing.referralDraft ||
        (existing.jobApplication
          ? await this.draftGenerator.generateReferralDraft(userId, {
              recipientName: existing.fullName,
              recipientHeadline: existing.headline,
              company: existing.jobApplication.job.company,
              roleTitle: existing.jobApplication.job.title,
              externalJobId: existing.jobApplication.job.sourceJobId,
              jobUrl: existing.jobApplication.job.canonicalUrl,
            })
          : null);

      existing = await this.prisma.outreachTarget.update({
        where: { id: existing.id },
        data: {
          status: 'CONNECTED',
          connectedAt: existing.connectedAt ?? new Date(),
          ...(referralDraft ? { referralDraft } : {}),
        },
        include: { jobApplication: { include: { job: true } } },
      });
      autoPromotedFromFirstDegree = true;
    }

    const appliedApps = await this.prisma.jobApplication.findMany({
      where: { userId, status: 'APPLIED' },
      include: { job: true, outreachCampaign: true },
      orderBy: { updatedAt: 'desc' },
      take: 25,
    });

    const recentApplications = appliedApps.map((a) => this.toApplicationOption(a));
    const profileCompany = input.company || existing?.company || '';

    const matchedApplications = profileCompany
      ? recentApplications.filter((app) => companiesMatch(app.company, profileCompany))
      : [];

    if (existing) {
      const target = this.toTargetRecord(existing);
      let suggestedAction: ResolveProfileResponse['suggestedAction'] = 'connect_note';
      let suggestedDraft = target.connectNoteDraft;

      if (
        target.status === 'CONNECTED' ||
        target.status === 'REFERRAL_SENT' ||
        target.status === 'REPLIED' ||
        isFirstDegree
      ) {
        suggestedAction = 'referral_message';
        if (persist && !target.referralDraft && existing.jobApplication) {
          suggestedDraft = await this.draftGenerator.generateReferralDraft(userId, {
            recipientName: target.fullName,
            recipientHeadline: target.headline,
            company: existing.jobApplication.job.company,
            roleTitle: existing.jobApplication.job.title,
            externalJobId: existing.jobApplication.job.sourceJobId,
            jobUrl: existing.jobApplication.job.canonicalUrl,
          });
          await this.prisma.outreachTarget.update({
            where: { id: existing.id },
            data: { referralDraft: suggestedDraft },
          });
          target.referralDraft = suggestedDraft;
        } else {
          suggestedDraft = target.referralDraft;
        }
      } else if (platform === 'x') {
        suggestedAction = 'x_dm';
        suggestedDraft = target.xOutreachDraft;
      }

      return {
        target,
        autoPromotedFromFirstDegree,
        savedAsConnection,
        matchedApplications,
        recentApplications,
        needsDisambiguation: !existing.jobApplicationId && matchedApplications.length > 1,
        suggestedAction,
        suggestedDraft,
      };
    }

    // New profile (not yet in OutreachTarget)
    if (matchedApplications.length === 1) {
      const match = matchedApplications[0];
      if (platform === 'x') {
        const draft = match.genericXDraft
          ? this.personalizeGreeting(match.genericXDraft, input.fullName)
          : persist
            ? (
                await this.draftGenerator.generateConnectAndXDrafts(userId, {
                  recipientName: input.fullName,
                  recipientHeadline: input.headline,
                  company: match.company,
                  roleTitle: match.title,
                  externalJobId: match.externalJobId,
                  jobUrl: match.canonicalUrl,
                })
              ).xMessage
            : null;

        return {
          target: null,
          autoPromotedFromFirstDegree: false,
          savedAsConnection,
          matchedApplications,
          recentApplications,
          needsDisambiguation: false,
          suggestedAction: 'x_dm',
          suggestedDraft: draft,
        };
      }

      if (isFirstDegree) {
        const referralDraft = persist
          ? await this.draftGenerator.generateReferralDraft(userId, {
              recipientName: input.fullName,
              recipientHeadline: input.headline,
              company: match.company,
              roleTitle: match.title,
              externalJobId: match.externalJobId,
              jobUrl: match.canonicalUrl,
            })
          : null;
        return {
          target: null,
          autoPromotedFromFirstDegree: false,
          savedAsConnection,
          matchedApplications,
          recentApplications,
          needsDisambiguation: false,
          suggestedAction: 'referral_message',
          suggestedDraft: referralDraft,
        };
      }

      const connectDraft = match.genericConnectDraft
        ? this.draftGenerator.enforceCharLimit(
            this.personalizeGreeting(match.genericConnectDraft, input.fullName),
            LINKEDIN_CONNECT_NOTE_MAX_CHARS,
          )
        : persist
          ? (
              await this.draftGenerator.generateConnectAndXDrafts(userId, {
                recipientName: input.fullName,
                recipientHeadline: input.headline,
                company: match.company,
                roleTitle: match.title,
                externalJobId: match.externalJobId,
                jobUrl: match.canonicalUrl,
              })
            ).connectNote
          : null;

      return {
        target: null,
        autoPromotedFromFirstDegree: false,
        savedAsConnection,
        matchedApplications,
        recentApplications,
        needsDisambiguation: false,
        suggestedAction: 'connect_note',
        suggestedDraft: connectDraft,
      };
    }

    return {
      target: null,
      autoPromotedFromFirstDegree: false,
      savedAsConnection,
      matchedApplications,
      recentApplications,
      needsDisambiguation: matchedApplications.length > 1 || matchedApplications.length === 0,
      suggestedAction: 'bind_application',
      suggestedDraft: null,
    };
  }

  async bindOrRecordTarget(
    userId: string,
    dto: BindOutreachTargetRequest,
  ): Promise<OutreachTargetRecord> {
    const canonicalUrl = normalizeProfileUrl(dto.profileUrl);
    const externalHandle = dto.externalHandle ?? extractExternalHandle(canonicalUrl);
    const normalizedName = normalizePersonName(dto.fullName);

    let campaignId: string | null = null;
    let roleTitle: string | null = null;
    let resolvedCompany = dto.company ?? null;
    let jobUrl: string | null = null;
    let externalJobId: string | null = null;

    if (dto.jobApplicationId) {
      const app = await this.prisma.jobApplication.findUnique({
        where: { id: dto.jobApplicationId },
        include: { job: true, outreachCampaign: true },
      });
      if (!app || app.userId !== userId) {
        throw new NotFoundException(`JobApplication "${dto.jobApplicationId}" not found`);
      }

      const campaign =
        app.outreachCampaign ?? (await this.upsertCampaignForApplication(userId, app.id));
      campaignId = campaign.id;
      roleTitle = app.job.title;
      resolvedCompany = resolvedCompany || app.job.company;
      jobUrl = app.job.canonicalUrl;
      externalJobId = app.job.sourceJobId;
    }

    const existing = await this.prisma.outreachTarget.findUnique({
      where: {
        userId_profileUrl: {
          userId,
          profileUrl: canonicalUrl,
        },
      },
    });

    let targetStatus: OutreachTargetStatus =
      dto.status ?? (existing?.status as OutreachTargetStatus | undefined) ?? 'APPLIED';
    if (!dto.status && dto.connectionDegree === '1st' && targetStatus === 'APPLIED') {
      targetStatus = 'CONNECTED';
    }

    let connectNoteDraft = existing?.connectNoteDraft ?? null;
    let xOutreachDraft = existing?.xOutreachDraft ?? null;
    let referralDraft = existing?.referralDraft ?? null;

    if (
      (dto.generateDraft || !connectNoteDraft || !referralDraft) &&
      resolvedCompany &&
      roleTitle
    ) {
      if (
        targetStatus === 'CONNECTED' ||
        targetStatus === 'REFERRAL_SENT' ||
        dto.connectionDegree === '1st'
      ) {
        if (!referralDraft || dto.generateDraft) {
          referralDraft = await this.draftGenerator.generateReferralDraft(userId, {
            recipientName: dto.fullName,
            recipientHeadline: dto.headline,
            company: resolvedCompany,
            roleTitle,
            externalJobId,
            jobUrl,
          });
        }
      } else if (!connectNoteDraft || !xOutreachDraft || dto.generateDraft) {
        const drafts = await this.draftGenerator.generateConnectAndXDrafts(userId, {
          recipientName: dto.fullName,
          recipientHeadline: dto.headline,
          company: resolvedCompany,
          roleTitle,
          externalJobId,
          jobUrl,
        });
        connectNoteDraft = drafts.connectNote;
        xOutreachDraft = drafts.xMessage;
      }
    }

    const now = new Date();
    const record = await this.prisma.outreachTarget.upsert({
      where: {
        userId_profileUrl: {
          userId,
          profileUrl: canonicalUrl,
        },
      },
      create: {
        userId,
        campaignId,
        jobApplicationId: dto.jobApplicationId ?? null,
        platform: dto.platform,
        profileUrl: canonicalUrl,
        externalHandle,
        fullName: dto.fullName.trim(),
        normalizedName,
        headline: dto.headline ?? null,
        company: resolvedCompany,
        roleTitle,
        persona: dto.persona ?? null,
        status: targetStatus,
        matchConfidence: dto.jobApplicationId ? 'exact' : 'needs_review',
        connectNoteDraft,
        xOutreachDraft,
        referralDraft,
        connectSentAt: targetStatus === 'CONNECT_SENT' ? now : null,
        connectedAt: targetStatus === 'CONNECTED' ? now : null,
        referralSentAt: targetStatus === 'REFERRAL_SENT' ? now : null,
        repliedAt: targetStatus === 'REPLIED' ? now : null,
      },
      update: {
        ...(campaignId ? { campaignId } : {}),
        ...(dto.jobApplicationId !== undefined ? { jobApplicationId: dto.jobApplicationId } : {}),
        ...(dto.headline !== undefined ? { headline: dto.headline } : {}),
        ...(resolvedCompany ? { company: resolvedCompany } : {}),
        ...(roleTitle ? { roleTitle } : {}),
        ...(dto.persona !== undefined ? { persona: dto.persona } : {}),
        fullName: dto.fullName.trim(),
        normalizedName,
        status: targetStatus,
        ...(dto.jobApplicationId ? { matchConfidence: 'exact' } : {}),
        ...(connectNoteDraft !== null ? { connectNoteDraft } : {}),
        ...(xOutreachDraft !== null ? { xOutreachDraft } : {}),
        ...(referralDraft !== null ? { referralDraft } : {}),
        ...(targetStatus === 'CONNECT_SENT' && !existing?.connectSentAt
          ? { connectSentAt: now }
          : {}),
        ...(targetStatus === 'CONNECTED' && !existing?.connectedAt ? { connectedAt: now } : {}),
        ...(targetStatus === 'REFERRAL_SENT' && !existing?.referralSentAt
          ? { referralSentAt: now }
          : {}),
        ...(targetStatus === 'REPLIED' && !existing?.repliedAt ? { repliedAt: now } : {}),
      },
      include: {
        jobApplication: { include: { job: true } },
      },
    });

    if (
      targetStatus === 'CONNECTED' ||
      targetStatus === 'REFERRAL_SENT' ||
      targetStatus === 'REPLIED' ||
      dto.connectionDegree === '1st'
    ) {
      await this.networkConnections.upsertFromProfile(userId, {
        platform: dto.platform,
        profileUrl: canonicalUrl,
        externalHandle,
        fullName: dto.fullName.trim(),
        normalizedName,
        headline: dto.headline ?? null,
        company: resolvedCompany,
      });
    }

    return this.toTargetRecord(record);
  }

  async updateTarget(
    userId: string,
    id: string,
    dto: UpdateOutreachTargetRequest,
  ): Promise<OutreachTargetRecord> {
    const existing = await this.prisma.outreachTarget.findUnique({
      where: { id },
      include: { jobApplication: { include: { job: true } } },
    });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException(`Outreach target "${id}" not found`);
    }

    if (dto.connectNoteDraft && dto.connectNoteDraft.length > LINKEDIN_CONNECT_NOTE_MAX_CHARS) {
      throw new BadRequestException(
        `LinkedIn connection note cannot exceed ${LINKEDIN_CONNECT_NOTE_MAX_CHARS} characters`,
      );
    }

    let campaignId = existing.campaignId;
    let roleTitle = existing.roleTitle;
    let referralDraft = dto.referralDraft ?? existing.referralDraft;

    if (dto.jobApplicationId) {
      const app = await this.prisma.jobApplication.findUnique({
        where: { id: dto.jobApplicationId },
        include: { job: true, outreachCampaign: true },
      });
      if (!app || app.userId !== userId) {
        throw new NotFoundException(`JobApplication "${dto.jobApplicationId}" not found`);
      }
      const campaign =
        app.outreachCampaign ?? (await this.upsertCampaignForApplication(userId, app.id));
      campaignId = campaign.id;
      roleTitle = app.job.title;

      if (!referralDraft && existing.status === 'CONNECTED') {
        referralDraft = await this.draftGenerator.generateReferralDraft(userId, {
          recipientName: existing.fullName,
          recipientHeadline: existing.headline,
          company: app.job.company,
          roleTitle: app.job.title,
          externalJobId: app.job.sourceJobId,
          jobUrl: app.job.canonicalUrl,
        });
      }
    }

    const now = new Date();
    const nextStatus = dto.status ?? (existing.status as OutreachTargetStatus);
    const updated = await this.prisma.outreachTarget.update({
      where: { id },
      data: {
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.jobApplicationId !== undefined ? { jobApplicationId: dto.jobApplicationId } : {}),
        ...(campaignId !== existing.campaignId ? { campaignId } : {}),
        ...(roleTitle !== existing.roleTitle ? { roleTitle } : {}),
        ...(dto.connectNoteDraft !== undefined ? { connectNoteDraft: dto.connectNoteDraft } : {}),
        ...(dto.xOutreachDraft !== undefined ? { xOutreachDraft: dto.xOutreachDraft } : {}),
        ...(referralDraft !== undefined ? { referralDraft } : {}),
        ...(dto.matchConfidence
          ? { matchConfidence: dto.matchConfidence }
          : dto.jobApplicationId
            ? { matchConfidence: 'exact' }
            : {}),
        ...(nextStatus === 'CONNECT_SENT' && !existing.connectSentAt ? { connectSentAt: now } : {}),
        ...(nextStatus === 'CONNECTED' && !existing.connectedAt ? { connectedAt: now } : {}),
        ...(nextStatus === 'REFERRAL_SENT' && !existing.referralSentAt
          ? { referralSentAt: now }
          : {}),
        ...(nextStatus === 'REPLIED' && !existing.repliedAt ? { repliedAt: now } : {}),
      },
      include: {
        jobApplication: { include: { job: true } },
      },
    });

    return this.toTargetRecord(updated);
  }

  async upsertCampaignForApplication(
    userId: string,
    jobApplicationId: string,
    batchDate?: string,
  ): Promise<OutreachCampaignRecord> {
    const existing = await this.prisma.outreachCampaign.findUnique({
      where: { jobApplicationId },
      include: {
        jobApplication: { include: { job: true } },
        _count: { select: { targets: true } },
      },
    });
    if (existing) {
      return this.toCampaignRecord(existing);
    }

    const app = await this.prisma.jobApplication.findUnique({
      where: { id: jobApplicationId },
      include: { job: true },
    });
    if (!app || app.userId !== userId) {
      throw new NotFoundException(`JobApplication "${jobApplicationId}" not found`);
    }

    const searchUrls = this.urlBuilder.buildForCompany(app.job.company);
    const drafts = await this.draftGenerator.generateConnectAndXDrafts(userId, {
      recipientName: null,
      company: app.job.company,
      roleTitle: app.job.title,
      externalJobId: app.job.sourceJobId,
      jobUrl: app.job.canonicalUrl,
    });

    const created = await this.prisma.outreachCampaign.create({
      data: {
        userId,
        jobApplicationId: app.id,
        externalJobId: app.job.sourceJobId,
        searchUrlsJson: JSON.stringify(searchUrls),
        genericConnectDraft: drafts.connectNote,
        genericXDraft: drafts.xMessage,
        batchDate: batchDate ?? new Date().toISOString().slice(0, 10),
      },
      include: {
        jobApplication: { include: { job: true } },
        _count: { select: { targets: true } },
      },
    });

    return this.toCampaignRecord(created);
  }

  private personalizeGreeting(template: string, fullName?: string): string {
    const firstName = fullName?.trim().split(/\s+/)[0];
    if (!firstName) return template;
    if (/^hi\s*,/i.test(template)) {
      return template.replace(/^hi\s*,/i, `Hi ${firstName},`);
    }
    return template;
  }

  private toApplicationOption(app: {
    id: string;
    appliedAt: Date | null;
    job: {
      id: string;
      company: string;
      title: string;
      canonicalUrl: string;
      sourceJobId: string | null;
    };
    outreachCampaign?: {
      id: string;
      genericConnectDraft: string | null;
      genericXDraft: string | null;
    } | null;
  }): MatchedApplicationOption {
    return {
      jobApplicationId: app.id,
      jobId: app.job.id,
      company: app.job.company,
      title: app.job.title,
      canonicalUrl: app.job.canonicalUrl,
      externalJobId: app.job.sourceJobId,
      appliedAt: app.appliedAt ? app.appliedAt.toISOString() : null,
      campaignId: app.outreachCampaign?.id ?? null,
      genericConnectDraft: app.outreachCampaign?.genericConnectDraft ?? null,
      genericXDraft: app.outreachCampaign?.genericXDraft ?? null,
    };
  }

  toCampaignRecord(row: any): OutreachCampaignRecord {
    let searchUrls: SearchUrlsByPlatform = {
      linkedin: { engineer: '', em: '', recruiter: '' },
      x: { engineer: '', em: '', recruiter: '' },
    };
    try {
      searchUrls = JSON.parse(row.searchUrlsJson) as SearchUrlsByPlatform;
    } catch {
      // Keep default structure if corrupt JSON
    }

    return {
      id: row.id,
      userId: row.userId,
      jobApplicationId: row.jobApplicationId,
      externalJobId: row.externalJobId,
      searchUrls,
      genericConnectDraft: row.genericConnectDraft,
      genericXDraft: row.genericXDraft,
      batchDate: row.batchDate,
      notifiedAt: row.notifiedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      ...(row.jobApplication?.job ? { job: toJobRecord(row.jobApplication.job) } : {}),
      ...(row._count ? { targetCount: row._count.targets } : {}),
    };
  }

  toTargetRecord(row: any): OutreachTargetRecord {
    return {
      id: row.id,
      userId: row.userId,
      campaignId: row.campaignId,
      jobApplicationId: row.jobApplicationId,
      platform: row.platform as OutreachPlatform,
      profileUrl: row.profileUrl,
      externalHandle: row.externalHandle,
      fullName: row.fullName,
      normalizedName: row.normalizedName,
      headline: row.headline,
      company: row.company,
      roleTitle: row.roleTitle,
      persona: row.persona as OutreachPersona | null,
      email: row.email,
      status: row.status as OutreachTargetStatus,
      matchConfidence: row.matchConfidence as OutreachMatchConfidence,
      connectNoteDraft: row.connectNoteDraft,
      xOutreachDraft: row.xOutreachDraft,
      referralDraft: row.referralDraft,
      gmailThreadId: row.gmailThreadId,
      lastError: row.lastError,
      connectSentAt: row.connectSentAt,
      connectedAt: row.connectedAt,
      referralNotifiedAt: row.referralNotifiedAt,
      referralSentAt: row.referralSentAt,
      repliedAt: row.repliedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      jobApplication: row.jobApplication
        ? {
            id: row.jobApplication.id,
            status: row.jobApplication.status,
            appliedAt: row.jobApplication.appliedAt,
            job: toJobRecord(row.jobApplication.job),
          }
        : null,
    };
  }
}
