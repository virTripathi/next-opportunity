import {
  BadRequestException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isSafeHttpUrl, OutreachJobRunResult } from '@next-opportunity/shared-types';
import { AppConfig } from '../../config/configuration';
import { HttpClientError } from '../../common/http/http-client.service';
import { formatGoogleUpstreamError } from '../../common/http/google-error.util';
import { PrismaService } from '../../storage/prisma.service';
import {
  buildDeduplicationKey,
  normalizeCompany,
  normalizeTitle,
} from '../../jobs/job-deduplication';
import { escapeSlackMrkdwn, isSlackConfigured, sendSlackAlert } from '../../jobs/slack.util';
import { GmailOAuthService } from './gmail-oauth.service';
import { GmailClientService } from './gmail-client.service';
import { ApplicationEmailParser } from '../parsers/application-email.parser';
import { LinkedInEmailParser } from '../parsers/linkedin-email.parser';
import { OutreachDraftGenerator } from '../engine/outreach-draft.generator';
import {
  extractExternalHandle,
  normalizePersonName,
  normalizeProfileUrl,
  OutreachService,
} from './outreach.service';
import { companiesMatch, NetworkConnectionsService } from './network-connections.service';

@Injectable()
export class OutreachJobsService {
  private readonly logger = new Logger(OutreachJobsService.name);
  private readonly activeMorningUsers = new Set<string>();
  private readonly activeEveningUsers = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly gmailOAuth: GmailOAuthService,
    private readonly gmailClient: GmailClientService,
    private readonly applicationParser: ApplicationEmailParser,
    private readonly linkedInParser: LinkedInEmailParser,
    private readonly draftGenerator: OutreachDraftGenerator,
    private readonly outreachService: OutreachService,
    private readonly networkConnections: NetworkConnectionsService,
  ) {}

  async runMorningIntake(userId: string): Promise<OutreachJobRunResult> {
    if (this.activeMorningUsers.has(userId)) {
      throw new BadRequestException('Morning outreach intake is already running for this user');
    }

    this.activeMorningUsers.add(userId);
    const ranAt = new Date();
    const batchDate = this.formatDateInTimezone(ranAt);
    const batchLimit = this.configService.get('OUTREACH_DAILY_BATCH_LIMIT', { infer: true });
    const errors: string[] = [];
    let processedEmails = 0;
    let createdOrUpdated = 0;
    let notifiedCount = 0;

    try {
      const gmailStatus = await this.gmailOAuth.getConnectionStatus(userId);
      const syncState = await this.prisma.gmailSyncState.findUnique({ where: { userId } });

      if (gmailStatus.connected) {
        const accessToken = await this.gmailOAuth.getValidAccessToken(userId);
        const query = this.buildMorningGmailQuery(syncState?.lastSyncedEmailAt ?? null);
        const messageRefs = await this.gmailClient.listMessages(accessToken, query, 40);

        for (const ref of messageRefs) {
          const alreadyProcessed = await this.prisma.gmailProcessedMessage.findUnique({
            where: { userId_gmailMessageId: { userId, gmailMessageId: ref.id } },
          });
          if (alreadyProcessed) continue;

          try {
            const msg = await this.gmailClient.getMessage(accessToken, ref.id);
            const parsed = await this.applicationParser.parse(msg);
            processedEmails++;

            let linkedEntityId: string | null = null;

            if (parsed.category === 'rejection' && parsed.company) {
              linkedEntityId = await this.markApplicationRejected(
                userId,
                parsed.company,
                parsed.roleTitle,
              );
              if (linkedEntityId) createdOrUpdated++;
            } else if (parsed.category === 'application_confirmation' && parsed.company) {
              const appId = await this.upsertAppliedJobFromEmail(userId, {
                company: parsed.company,
                roleTitle: parsed.roleTitle || 'Software Engineer',
                externalJobId: parsed.externalJobId,
                jobUrl: parsed.jobUrl,
                receivedAt: msg.receivedAt,
                subject: msg.subject,
              });
              linkedEntityId = appId;
              await this.outreachService.upsertCampaignForApplication(userId, appId, batchDate);
              createdOrUpdated++;
            }

            await this.prisma.gmailProcessedMessage.create({
              data: {
                userId,
                gmailMessageId: msg.id,
                gmailThreadId: msg.threadId,
                category: parsed.category,
                subject: msg.subject.slice(0, 300),
                sender: msg.from.slice(0, 200),
                receivedAt: msg.receivedAt,
                linkedEntityId,
                summary: parsed.company
                  ? `${parsed.company}${parsed.roleTitle ? ` - ${parsed.roleTitle}` : ''}`
                  : null,
              },
            });
          } catch (err: any) {
            errors.push(`Email ${ref.id}: ${formatGoogleUpstreamError(err, 'Gmail')}`);
          }
        }
      } else {
        errors.push('Gmail is not connected; skipped inbox scan and prepared local APPLIED jobs.');
      }

      // Ensure local APPLIED jobs without outreach campaigns get prepared up to batchLimit
      const pendingApps = await this.prisma.jobApplication.findMany({
        where: {
          userId,
          status: 'APPLIED',
          outreachCampaign: null,
        },
        orderBy: { appliedAt: 'desc' },
        take: batchLimit,
      });

      for (const app of pendingApps) {
        try {
          await this.outreachService.upsertCampaignForApplication(userId, app.id, batchDate);
          createdOrUpdated++;
        } catch (err: any) {
          errors.push(`Campaign prep for application ${app.id}: ${err.message || String(err)}`);
        }
      }

      // Deliver one Slack digest for un-notified campaigns
      const unnotified = await this.prisma.outreachCampaign.findMany({
        where: {
          userId,
          notifiedAt: null,
          jobApplication: { status: 'APPLIED' },
        },
        include: { jobApplication: { include: { job: true } } },
        orderBy: { createdAt: 'desc' },
        take: batchLimit,
      });

      const isMultiUserPro = this.configService.get('APP_EDITION', { infer: true }) === 'pro';
      if (unnotified.length > 0 && isSlackConfigured() && !isMultiUserPro) {
        await this.sendMorningSlackDigest(userId, unnotified);
        await this.prisma.outreachCampaign.updateMany({
          where: { id: { in: unnotified.map((c) => c.id) } },
          data: { notifiedAt: ranAt },
        });
        notifiedCount = unnotified.length;
      }

      const morningStatus =
        errors.length === 0 ? 'success' : gmailStatus.connected ? 'partial' : 'partial';

      await this.prisma.gmailSyncState.upsert({
        where: { userId },
        create: {
          userId,
          lastMorningRunAt: ranAt,
          lastMorningStatus: morningStatus,
          lastMorningError: errors.length > 0 ? errors.join(' | ').slice(0, 1000) : null,
          lastSyncedEmailAt: gmailStatus.connected ? ranAt : null,
        },
        update: {
          lastMorningRunAt: ranAt,
          lastMorningStatus: morningStatus,
          lastMorningError: errors.length > 0 ? errors.join(' | ').slice(0, 1000) : null,
          ...(gmailStatus.connected ? { lastSyncedEmailAt: ranAt } : {}),
        },
      });

      return {
        job: 'morning',
        processedEmails,
        createdOrUpdated,
        notifiedCount,
        errors,
        ranAt: ranAt.toISOString(),
      };
    } catch (err: any) {
      const msg = formatGoogleUpstreamError(err, 'Gmail') || 'Morning outreach intake failed';
      this.logger.error(`Morning outreach intake failed for user ${userId}: ${msg}`);
      await this.prisma.gmailSyncState.upsert({
        where: { userId },
        create: {
          userId,
          lastMorningRunAt: ranAt,
          lastMorningStatus: 'failed',
          lastMorningError: msg.slice(0, 500),
        },
        update: {
          lastMorningRunAt: ranAt,
          lastMorningStatus: 'failed',
          lastMorningError: msg.slice(0, 500),
        },
      });
      if (err instanceof HttpException) {
        throw err;
      }
      if (err instanceof HttpClientError) {
        throw new InternalServerErrorException(msg);
      }
      throw err;
    } finally {
      this.activeMorningUsers.delete(userId);
    }
  }

  async runEveningSync(userId: string): Promise<OutreachJobRunResult> {
    if (this.activeEveningUsers.has(userId)) {
      throw new BadRequestException('Evening outreach sync is already running for this user');
    }

    this.activeEveningUsers.add(userId);
    const ranAt = new Date();
    const errors: string[] = [];
    let processedEmails = 0;
    let createdOrUpdated = 0;
    let notifiedCount = 0;

    try {
      const gmailStatus = await this.gmailOAuth.getConnectionStatus(userId);
      if (!gmailStatus.connected) {
        throw new BadRequestException(
          'Gmail is not connected. Connect Gmail in the Outreach Hub to track connection acceptances.',
        );
      }

      const accessToken = await this.gmailOAuth.getValidAccessToken(userId);
      const messageRefs = await this.gmailClient.listMessages(
        accessToken,
        'from:linkedin.com newer_than:14d',
        40,
      );

      for (const ref of messageRefs) {
        const alreadyProcessed = await this.prisma.gmailProcessedMessage.findUnique({
          where: { userId_gmailMessageId: { userId, gmailMessageId: ref.id } },
        });
        if (alreadyProcessed) continue;

        try {
          const msg = await this.gmailClient.getMessage(accessToken, ref.id);
          const parsed = await this.linkedInParser.parse(msg);
          processedEmails++;

          let linkedEntityId: string | null = null;
          let category: string = 'ignored';

          if (parsed.kind === 'acceptance' && parsed.fullName) {
            category = 'linkedin_acceptance';
            linkedEntityId = await this.handleLinkedInAcceptance(userId, {
              fullName: parsed.fullName,
              company: parsed.company,
              headline: parsed.headline,
              profileUrl: parsed.profileUrl,
              acceptedAt: msg.receivedAt,
            });
            if (linkedEntityId) createdOrUpdated++;
          } else if (parsed.kind === 'reply' && parsed.fullName) {
            category = 'linkedin_reply';
            linkedEntityId = await this.handleLinkedInReply(userId, {
              fullName: parsed.fullName,
              profileUrl: parsed.profileUrl,
              repliedAt: msg.receivedAt,
            });
            if (linkedEntityId) createdOrUpdated++;
          }

          await this.prisma.gmailProcessedMessage.create({
            data: {
              userId,
              gmailMessageId: msg.id,
              gmailThreadId: msg.threadId,
              category,
              subject: msg.subject.slice(0, 300),
              sender: msg.from.slice(0, 200),
              receivedAt: msg.receivedAt,
              linkedEntityId,
              summary: parsed.fullName
                ? `${parsed.fullName}${parsed.company ? ` (${parsed.company})` : ''}`
                : null,
            },
          });
        } catch (err: any) {
          errors.push(`Email ${ref.id}: ${formatGoogleUpstreamError(err, 'Gmail')}`);
        }
      }

      // Notify once per newly connected target with ready referral draft
      const toNotify = await this.prisma.outreachTarget.findMany({
        where: {
          userId,
          status: 'CONNECTED',
          referralNotifiedAt: null,
          matchConfidence: { not: 'needs_review' },
        },
        include: { jobApplication: { include: { job: true } } },
        orderBy: { connectedAt: 'desc' },
        take: 20,
      });

      const isMultiUserPro = this.configService.get('APP_EDITION', { infer: true }) === 'pro';
      if (toNotify.length > 0 && isSlackConfigured() && !isMultiUserPro) {
        await this.sendEveningSlackDigest(toNotify);
        await this.prisma.outreachTarget.updateMany({
          where: { id: { in: toNotify.map((t) => t.id) } },
          data: { referralNotifiedAt: ranAt },
        });
        notifiedCount = toNotify.length;
      }

      await this.prisma.gmailSyncState.upsert({
        where: { userId },
        create: {
          userId,
          lastEveningRunAt: ranAt,
          lastEveningStatus: errors.length === 0 ? 'success' : 'partial',
          lastEveningError: errors.length > 0 ? errors.join(' | ').slice(0, 1000) : null,
          lastSyncedEmailAt: ranAt,
        },
        update: {
          lastEveningRunAt: ranAt,
          lastEveningStatus: errors.length === 0 ? 'success' : 'partial',
          lastEveningError: errors.length > 0 ? errors.join(' | ').slice(0, 1000) : null,
          lastSyncedEmailAt: ranAt,
        },
      });

      return {
        job: 'evening',
        processedEmails,
        createdOrUpdated,
        notifiedCount,
        errors,
        ranAt: ranAt.toISOString(),
      };
    } catch (err: any) {
      const msg = formatGoogleUpstreamError(err, 'Gmail') || 'Evening outreach sync failed';
      this.logger.error(`Evening outreach sync failed for user ${userId}: ${msg}`);
      await this.prisma.gmailSyncState.upsert({
        where: { userId },
        create: {
          userId,
          lastEveningRunAt: ranAt,
          lastEveningStatus: 'failed',
          lastEveningError: msg.slice(0, 500),
        },
        update: {
          lastEveningRunAt: ranAt,
          lastEveningStatus: 'failed',
          lastEveningError: msg.slice(0, 500),
        },
      });
      if (err instanceof HttpException) {
        throw err;
      }
      if (err instanceof HttpClientError) {
        throw new InternalServerErrorException(msg);
      }
      throw err;
    } finally {
      this.activeEveningUsers.delete(userId);
    }
  }

  private buildMorningGmailQuery(lastSyncedAt: Date | null): string {
    const terms =
      '(applied OR application OR "thank you for" OR "unfortunately" OR "not moving forward" OR position) -from:invitations@linkedin.com -from:messaging-digest@linkedin.com';
    if (lastSyncedAt) {
      // Backtrack 24h for safety; GmailProcessedMessage prevents duplicates
      const epochSec = Math.max(0, Math.floor(lastSyncedAt.getTime() / 1000) - 86400);
      return `${terms} after:${epochSec}`;
    }
    return `${terms} newer_than:7d`;
  }

  private async upsertAppliedJobFromEmail(
    userId: string,
    info: {
      company: string;
      roleTitle: string;
      externalJobId: string | null;
      jobUrl: string | null;
      receivedAt: Date;
      subject: string;
    },
  ): Promise<string> {
    const canonicalUrl =
      info.jobUrl ||
      `https://gmail.local/application/${encodeURIComponent(normalizeCompany(info.company))}/${encodeURIComponent(normalizeTitle(info.roleTitle))}`;

    const deduplicationKey = buildDeduplicationKey({
      sourceId: 'gmail',
      sourceJobId: info.externalJobId,
      ownerUserId: userId,
      canonicalUrl,
      company: info.company,
      title: info.roleTitle,
      applyUrl: info.jobUrl,
      rawSalary: null,
      description: info.subject,
      location: null,
      workMode: null,
      employmentType: null,
      seniority: null,
      postedAt: info.receivedAt,
    });

    const job = await this.prisma.job.upsert({
      where: { deduplicationKey },
      create: {
        sourceId: 'gmail',
        sourceJobId: info.externalJobId,
        ownerUserId: userId,
        deduplicationKey,
        canonicalUrl,
        applyUrl: info.jobUrl,
        company: info.company,
        title: info.roleTitle,
        description: `Imported from Gmail confirmation: ${info.subject}`,
        postedAt: info.receivedAt,
      },
      update: {
        lastSeenAt: new Date(),
        ...(info.externalJobId ? { sourceJobId: info.externalJobId } : {}),
        ...(info.jobUrl ? { applyUrl: info.jobUrl } : {}),
      },
    });

    const existingApp = await this.prisma.jobApplication.findUnique({
      where: { userId_jobId: { userId, jobId: job.id } },
    });

    if (!existingApp) {
      const created = await this.prisma.jobApplication.create({
        data: {
          userId,
          jobId: job.id,
          status: 'APPLIED',
          appliedAt: info.receivedAt,
        },
      });
      return created.id;
    }

    if (existingApp.status === 'SAVED' || existingApp.status === 'VIEWED') {
      const updated = await this.prisma.jobApplication.update({
        where: { id: existingApp.id },
        data: {
          status: 'APPLIED',
          appliedAt: existingApp.appliedAt ?? info.receivedAt,
        },
      });
      return updated.id;
    }

    return existingApp.id;
  }

  private async markApplicationRejected(
    userId: string,
    company: string,
    roleTitle: string | null,
  ): Promise<string | null> {
    const normComp = normalizeCompany(company);
    if (!normComp) return null;

    const apps = await this.prisma.jobApplication.findMany({
      where: {
        userId,
        status: { in: ['VIEWED', 'SAVED', 'APPLIED', 'INTERVIEWING'] },
      },
      include: { job: true },
    });

    const companyMatches = apps.filter((a) => normalizeCompany(a.job.company) === normComp);
    if (companyMatches.length === 0) return null;

    let match = companyMatches[0];
    if (companyMatches.length > 1 && roleTitle) {
      const normRole = normalizeTitle(roleTitle);
      const exactRole = companyMatches.find((a) => normalizeTitle(a.job.title) === normRole);
      if (!exactRole) return null;
      match = exactRole;
    } else if (companyMatches.length > 1) {
      return null;
    }

    await this.prisma.jobApplication.update({
      where: { id: match.id },
      data: { status: 'REJECTED' },
    });
    return match.id;
  }

  private buildSyntheticProfileUrl(
    fullName: string,
    company: string | null,
    timestamp: Date,
  ): string {
    const params = new URLSearchParams({ keywords: fullName });
    if (company) {
      params.set('company', normalizeCompany(company));
    }
    params.set('ts', String(timestamp.getTime()));
    return `https://www.linkedin.com/search/results/people/?${params.toString()}`;
  }

  private isNameAndCompanyCompatible(
    target: {
      externalHandle?: string | null;
      company?: string | null;
      jobApplication?: { job?: { company?: string | null } | null } | null;
    },
    eventExternalHandle: string | null,
    eventCompany: string | null,
  ): boolean {
    if (
      eventExternalHandle &&
      target.externalHandle &&
      target.externalHandle !== eventExternalHandle
    ) {
      return false;
    }
    const targetCompany = target.company || target.jobApplication?.job?.company || null;
    if (eventCompany && targetCompany && !companiesMatch(targetCompany, eventCompany)) {
      return false;
    }
    return true;
  }

  private async handleLinkedInAcceptance(
    userId: string,
    event: {
      fullName: string;
      company: string | null;
      headline: string | null;
      profileUrl: string | null;
      acceptedAt: Date;
    },
  ): Promise<string | null> {
    const normalizedName = normalizePersonName(event.fullName);
    const canonicalProfileUrl = event.profileUrl
      ? normalizeProfileUrl(event.profileUrl)
      : this.buildSyntheticProfileUrl(event.fullName, event.company, event.acceptedAt);
    const externalHandle = event.profileUrl ? extractExternalHandle(event.profileUrl) : null;

    if (event.profileUrl) {
      await this.networkConnections.upsertFromProfile(userId, {
        platform: 'linkedin',
        profileUrl: canonicalProfileUrl,
        externalHandle,
        fullName: event.fullName,
        normalizedName,
        headline: event.headline,
        company: event.company,
      });
    }

    // Tier 1: Strong handle/URL match first, then company-scoped normalizedName fallback
    let existingTarget =
      externalHandle || event.profileUrl
        ? await this.prisma.outreachTarget.findFirst({
            where: {
              userId,
              platform: 'linkedin',
              status: { in: ['APPLIED', 'CONNECT_SENT', 'CONNECTED'] },
              OR: [
                ...(externalHandle ? [{ externalHandle }] : []),
                ...(event.profileUrl ? [{ profileUrl: canonicalProfileUrl }] : []),
              ],
            },
            include: { jobApplication: { include: { job: true } } },
          })
        : null;

    if (!existingTarget && typeof this.prisma.outreachTarget.findMany === 'function') {
      const candidates = await this.prisma.outreachTarget.findMany({
        where: {
          userId,
          platform: 'linkedin',
          status: { in: ['APPLIED', 'CONNECT_SENT', 'CONNECTED'] },
          normalizedName,
        },
        include: { jobApplication: { include: { job: true } } },
      });
      existingTarget =
        candidates.find((c) => this.isNameAndCompanyCompatible(c, externalHandle, event.company)) ??
        null;
    }

    if (existingTarget) {
      let referralDraft = existingTarget.referralDraft;
      if (!referralDraft && existingTarget.jobApplication) {
        referralDraft = await this.draftGenerator.generateReferralDraft(userId, {
          recipientName: existingTarget.fullName,
          recipientHeadline: event.headline ?? existingTarget.headline,
          company: existingTarget.jobApplication.job.company,
          roleTitle: existingTarget.jobApplication.job.title,
          externalJobId: existingTarget.jobApplication.job.sourceJobId,
          jobUrl: existingTarget.jobApplication.job.canonicalUrl,
        });
      }

      const updated = await this.prisma.outreachTarget.update({
        where: { id: existingTarget.id },
        data: {
          status: existingTarget.status === 'CONNECTED' ? existingTarget.status : 'CONNECTED',
          connectedAt: existingTarget.connectedAt ?? event.acceptedAt,
          ...(event.profileUrl && existingTarget.profileUrl.includes('/search/results/')
            ? { profileUrl: canonicalProfileUrl, externalHandle }
            : {}),
          ...(event.headline && !existingTarget.headline ? { headline: event.headline } : {}),
          ...(event.company && !existingTarget.company ? { company: event.company } : {}),
          ...(referralDraft ? { referralDraft } : {}),
        },
      });
      return updated.id;
    }

    // Tier 2: Company fallback matching (when user sent connect via Slack without Extension)
    const appliedApps = await this.prisma.jobApplication.findMany({
      where: { userId, status: 'APPLIED' },
      include: { job: true, outreachCampaign: true },
      orderBy: { appliedAt: 'desc' },
    });

    const companyMatches = event.company
      ? appliedApps.filter((a) => companiesMatch(a.job.company, event.company))
      : [];

    const matchedApp = companyMatches.length === 1 ? companyMatches[0] : null;
    const matchConfidence = matchedApp ? 'company_fallback' : 'needs_review';

    const referralDraft = matchedApp
      ? await this.draftGenerator.generateReferralDraft(userId, {
          recipientName: event.fullName,
          recipientHeadline: event.headline,
          company: matchedApp.job.company,
          roleTitle: matchedApp.job.title,
          externalJobId: matchedApp.job.sourceJobId,
          jobUrl: matchedApp.job.canonicalUrl,
        })
      : null;

    const created = await this.prisma.outreachTarget.upsert({
      where: { userId_profileUrl: { userId, profileUrl: canonicalProfileUrl } },
      create: {
        userId,
        campaignId: matchedApp?.outreachCampaign?.id ?? null,
        jobApplicationId: matchedApp?.id ?? null,
        platform: 'linkedin',
        profileUrl: canonicalProfileUrl,
        externalHandle,
        fullName: event.fullName,
        normalizedName,
        headline: event.headline,
        company: event.company ?? matchedApp?.job.company ?? null,
        roleTitle: matchedApp?.job.title ?? null,
        status: 'CONNECTED',
        matchConfidence,
        referralDraft,
        connectedAt: event.acceptedAt,
      },
      update: {
        status: 'CONNECTED',
        connectedAt: event.acceptedAt,
        ...(referralDraft ? { referralDraft } : {}),
      },
    });

    return created.id;
  }

  private async handleLinkedInReply(
    userId: string,
    event: { fullName: string; profileUrl: string | null; repliedAt: Date },
  ): Promise<string | null> {
    const normalizedName = normalizePersonName(event.fullName);
    const externalHandle = event.profileUrl ? extractExternalHandle(event.profileUrl) : null;

    let target = externalHandle
      ? await this.prisma.outreachTarget.findFirst({
          where: {
            userId,
            status: { in: ['CONNECTED', 'REFERRAL_SENT'] },
            externalHandle,
          },
        })
      : null;

    if (!target && typeof this.prisma.outreachTarget.findMany === 'function') {
      const candidates = await this.prisma.outreachTarget.findMany({
        where: {
          userId,
          status: { in: ['CONNECTED', 'REFERRAL_SENT'] },
          normalizedName,
        },
      });
      if (candidates.length === 1 && (!externalHandle || !candidates[0].externalHandle)) {
        target = candidates[0];
      }
    }

    if (!target) return null;

    await this.prisma.outreachTarget.update({
      where: { id: target.id },
      data: {
        status: 'REPLIED',
        repliedAt: target.repliedAt ?? event.repliedAt,
      },
    });
    return target.id;
  }

  private async sendMorningSlackDigest(userId: string, campaigns: any[]): Promise<void> {
    const allConnections = await this.networkConnections.listForUser(userId);
    const lines = campaigns.slice(0, 10).map((c, idx) => {
      const job = c.jobApplication.job;
      let urls: any = {};
      try {
        urls = JSON.parse(c.searchUrlsJson);
      } catch {
        urls = {};
      }
      const engUrl =
        urls?.linkedin?.engineer && isSafeHttpUrl(urls.linkedin.engineer)
          ? urls.linkedin.engineer
          : '';
      const emUrl = urls?.linkedin?.em && isSafeHttpUrl(urls.linkedin.em) ? urls.linkedin.em : '';
      const recUrl =
        urls?.linkedin?.recruiter && isSafeHttpUrl(urls.linkedin.recruiter)
          ? urls.linkedin.recruiter
          : '';
      const xUrl = urls?.x?.engineer && isSafeHttpUrl(urls.x.engineer) ? urls.x.engineer : '';
      const jobIdTag = c.externalJobId ? ` (${escapeSlackMrkdwn(c.externalJobId)})` : '';
      const known = this.networkConnections.filterMatchingCompany(allConnections, job.company);
      const knownLine =
        known.length > 0
          ? `1st-degree connections: ${known
              .slice(0, 4)
              .map((k) =>
                isSafeHttpUrl(k.profileUrl)
                  ? `<${k.profileUrl.replace(/[<>]/g, '')}|${escapeSlackMrkdwn(k.fullName)}>`
                  : escapeSlackMrkdwn(k.fullName),
              )
              .join(', ')}`
          : null;

      return [
        `*${idx + 1}. ${escapeSlackMrkdwn(job.company)} — ${escapeSlackMrkdwn(job.title)}${jobIdTag}*`,
        knownLine,
        `People: ${engUrl ? `<${engUrl}|Engineers>` : 'Engineers'} | ${emUrl ? `<${emUrl}|EMs>` : 'EMs'} | ${recUrl ? `<${recUrl}|Recruiters>` : 'Recruiters'}${xUrl ? ` | <${xUrl}|X>` : ''}`,
        c.genericConnectDraft ? `\`\`\`${escapeSlackMrkdwn(c.genericConnectDraft)}\`\`\`` : '',
      ]
        .filter(Boolean)
        .join('\n');
    });

    const text = `Morning Outreach Batch (${campaigns.length} roles ready)`;
    const blocks = [
      {
        type: 'header',
        text: { type: 'plain_text', text: `Morning Outreach Queue (${campaigns.length})` },
      },
      {
        type: 'section',
        text: { type: 'mrkdwn', text: lines.join('\n\n').slice(0, 2900) },
      },
    ];

    await sendSlackAlert(text, blocks);
  }

  private async sendEveningSlackDigest(targets: any[]): Promise<void> {
    const lines = targets.slice(0, 10).map((t, idx) => {
      const role = t.jobApplication?.job
        ? `${t.jobApplication.job.company} — ${t.jobApplication.job.title}`
        : t.company || 'Unknown Role';
      const personLabel = escapeSlackMrkdwn(t.fullName);
      const personLink = isSafeHttpUrl(t.profileUrl)
        ? `<${t.profileUrl.replace(/[<>]/g, '')}|${personLabel}>`
        : personLabel;
      return [
        `*${idx + 1}. ${personLink}* accepted (${escapeSlackMrkdwn(role)})`,
        t.referralDraft ? `\`\`\`${escapeSlackMrkdwn(t.referralDraft.slice(0, 800))}\`\`\`` : '',
      ]
        .filter(Boolean)
        .join('\n');
    });

    const text = `Evening Referral Queue (${targets.length} new connections)`;
    const blocks = [
      {
        type: 'header',
        text: { type: 'plain_text', text: `Evening Referral Queue (${targets.length})` },
      },
      {
        type: 'section',
        text: { type: 'mrkdwn', text: lines.join('\n\n').slice(0, 2900) },
      },
    ];

    await sendSlackAlert(text, blocks);
  }

  private formatDateInTimezone(date: Date): string {
    const tz = this.configService.get('OUTREACH_TIMEZONE', { infer: true }) || 'UTC';
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
    } catch {
      return date.toISOString().slice(0, 10);
    }
  }
}
