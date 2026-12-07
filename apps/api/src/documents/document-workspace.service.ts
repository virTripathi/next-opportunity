import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { formatGoogleUpstreamError } from '../common/http/google-error.util';
import { HttpClientError } from '../common/http/http-client.service';
import { extractSalaryFromText, inferWorkMode, stripHtml } from '../common/text-utils';
import { isSkillEvidencedInText } from '../ranking/funnel/job-skill-extractor';
import { PrismaService } from '../storage/prisma.service';
import { StorageFileDescriptor } from './contracts/storage-provider.interface';
import { DriveAccountService } from './drive-account.service';
import {
  GoogleDriveCredentials,
  GoogleDriveStorageProvider,
} from './storage/google-drive.storage-provider';
import { StorageProviderRegistry } from './storage/storage-provider.registry';

/**
 * Orchestrates per-job Google Drive dossiers and saved markdown career strategy reports.
 */
@Injectable()
export class DocumentWorkspaceService {
  private readonly logger = new Logger(DocumentWorkspaceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storageRegistry: StorageProviderRegistry,
    private readonly driveAccounts: DriveAccountService,
  ) {}

  async createJobApplicationWorkspace(userId: string, jobId: string) {
    const job = await this.prisma.job.findUnique({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException(`Job with ID ${jobId} not found`);
    }
    if (job.ownerUserId && job.ownerUserId !== userId) {
      throw new ForbiddenException('Access denied: job belongs to another user');
    }

    const jobScore = await this.prisma.jobScore.findFirst({
      where: { jobId, userId },
    });

    const cleanDescription = stripHtml(job.description);
    const resolvedWorkMode =
      job.workMode ||
      inferWorkMode(job.title, job.location, undefined, cleanDescription) ||
      'Not specified';
    const resolvedSalary =
      job.rawSalary || extractSalaryFromText(cleanDescription) || 'Not specified';
    const jdText = `${job.title}\n${cleanDescription}`;

    const safeCompany = job.company.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeTitle = job.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    const folderName = `${safeCompany} - ${safeTitle}`;

    const overviewContent = `# ${job.title} — ${job.company}

- **Company:** ${job.company}
- **Role:** ${job.title}
- **Location:** ${job.location || 'Not specified'}
- **Work Mode:** ${resolvedWorkMode}
- **Compensation:** ${resolvedSalary}
- **Employment Type:** ${job.employmentType || 'Not specified'}
- **Canonical URL:** ${job.canonicalUrl}
- **Saved At:** ${new Date().toISOString()}

## Job Description
${cleanDescription || 'No description provided.'}
`;

    const scorePct = jobScore ? Math.round(jobScore.score * 100) : null;
    const groundedMatched = this.parseGroundedSkillList(jobScore?.matchedSkills, jdText);
    const matchedLower = new Set(groundedMatched.map((s) => s.toLowerCase()));
    const groundedMissing = this.parseGroundedSkillList(
      jobScore?.missingSkills,
      jdText,
      matchedLower,
    );

    const strengthsList =
      groundedMatched.length > 0
        ? groundedMatched.map((s) => `- ${s}`).join('\n')
        : '- No explicit technical skill overlap identified in the posting';
    const gapsList =
      groundedMissing.length > 0
        ? groundedMissing.map((g) => `- ${g}`).join('\n')
        : '- None identified from posting requirements';
    const strategySection = jobScore?.reportMarkdown?.trim()
      ? `\n## Strategy & Evaluation Report\n${jobScore.reportMarkdown.trim()}\n`
      : '';

    const pitchContent = `# Application Strategy & AI Match Analysis: ${job.title}

- **Match Score:** ${scorePct !== null ? `${scorePct}%` : 'Pending ranking'}
- **Verdict:** ${jobScore?.verdict || 'Pending evaluation'}
- **Analyzed At:** ${new Date().toISOString()}

## Match Rationale & Summary
${jobScore?.explanation || 'Evaluation pending or based on initial candidate profile match.'}

## Aligned Technical Skills
${strengthsList}

## Missing Requirements & Gaps
${gapsList}
${strategySection}`;

    const googleAccount = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider: 'google_drive' },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });

    if (!googleAccount) {
      throw new BadRequestException(
        'Google Drive is not connected. Connect Google Drive in Profile > Connections to create a Drive workspace.',
      );
    }

    const provider = this.storageRegistry.get('google_drive');
    const rawCreds =
      (await this.driveAccounts.getDecryptedCredentials(userId, 'google_drive')) ?? undefined;
    const creds = rawCreds as GoogleDriveCredentials | undefined;

    if (!(provider instanceof GoogleDriveStorageProvider) || !creds?.accessToken) {
      throw new BadRequestException(
        'Google Drive credentials are missing or invalid. Reconnect Google Drive in Profile > Connections.',
      );
    }

    try {
      const validToken = await provider.getValidAccessToken(creds);
      const rootFolderId = await provider.getOrCreateAppFolder(validToken, 'NextOpportunity');
      const appsFolderId = await provider.getOrCreateAppFolder(
        validToken,
        'Applications',
        rootFolderId,
      );
      const parentFolderId = await provider.getOrCreateAppFolder(
        validToken,
        folderName,
        appsFolderId,
      );
      creds.appFolderId = parentFolderId;

      const overviewDesc = await provider.upload(
        {
          name: 'job_overview.md',
          buffer: Buffer.from(overviewContent, 'utf-8'),
          mimeType: 'text/markdown',
        },
        creds,
      );

      const pitchDesc = await provider.upload(
        {
          name: 'tailored_pitch.md',
          buffer: Buffer.from(pitchContent, 'utf-8'),
          mimeType: 'text/markdown',
        },
        creds,
      );

      const folderUrl = `https://drive.google.com/drive/folders/${parentFolderId}`;

      try {
        const existingDocs = await this.prisma.userDocument.findMany({
          where: { userId, type: 'workspace_dossier' },
        });
        const matchedDoc = existingDocs.find((d) => {
          try {
            const meta = JSON.parse(d.storageMetadata || '{}') as { jobId?: string };
            return meta.jobId === jobId;
          } catch {
            return false;
          }
        });
        const metaPayload = JSON.stringify({
          jobId,
          folderId: parentFolderId,
          folderUrl,
          files: [
            { name: 'job_overview.md', url: overviewDesc.webViewUrl },
            { name: 'tailored_pitch.md', url: pitchDesc.webViewUrl },
          ],
        });
        if (matchedDoc) {
          await this.prisma.userDocument.update({
            where: { id: matchedDoc.id },
            data: {
              storageKey: parentFolderId,
              storageLocation: parentFolderId,
              webViewUrl: folderUrl,
              storageMetadata: metaPayload,
              lastSyncedAt: new Date(),
            },
          });
        } else {
          await this.prisma.userDocument.create({
            data: {
              userId,
              type: 'workspace_dossier',
              title: folderName,
              targetRole: job.title,
              isPrimary: false,
              storageProvider: 'google_drive',
              storageKey: parentFolderId,
              storageLocation: parentFolderId,
              fileName: `${folderName}.md`,
              mimeType: 'text/markdown',
              webViewUrl: folderUrl,
              storageMetadata: metaPayload,
            },
          });
        }
      } catch (regErr) {
        this.logger.warn(`Could not persist workspace dossier index: ${regErr}`);
      }

      return {
        status: 'created',
        storageProvider: 'google_drive',
        folderName,
        webViewUrl: folderUrl,
        files: [
          { name: 'job_overview.md', url: overviewDesc.webViewUrl },
          { name: 'tailored_pitch.md', url: pitchDesc.webViewUrl },
        ],
        message: `Application dossier created in Google Drive under NextOpportunity/Applications/${folderName}`,
      };
    } catch (err: unknown) {
      if (err instanceof HttpException) {
        throw err;
      }
      const msg = formatGoogleUpstreamError(err, 'Google Drive');
      this.logger.error(`Google Drive workspace creation failed for user ${userId}: ${msg}`);
      if (err instanceof HttpClientError && err.status === 401) {
        throw new BadRequestException(msg);
      }
      throw new InternalServerErrorException(msg);
    }
  }

  async saveCareerStrategyReport(
    userId: string,
    job: { id: string; title: string; company: string },
    filename: string,
    markdownContent: string,
  ): Promise<{ storageProvider: string; storageKey: string; webViewUrl?: string }> {
    const safeCompany = job.company.replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeTitle = job.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    const folderName = `${safeCompany} - ${safeTitle}`;
    const safeFilename = filename.endsWith('.md') ? filename : `${filename}.md`;

    const googleAccount = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider: 'google_drive' },
    });

    const providerName = googleAccount ? 'google_drive' : 'local';
    const provider = this.storageRegistry.get(providerName);
    const rawCreds = await this.driveAccounts.getDecryptedCredentials(userId, providerName);
    const creds = rawCreds as GoogleDriveCredentials | undefined;

    let descriptor: StorageFileDescriptor;
    const buffer = Buffer.from(markdownContent, 'utf-8');

    if (
      providerName === 'google_drive' &&
      provider instanceof GoogleDriveStorageProvider &&
      creds?.accessToken
    ) {
      try {
        const validToken = await provider.getValidAccessToken(creds);
        const rootFolderId = await provider.getOrCreateAppFolder(validToken, 'NextOpportunity');
        const appsFolderId = await provider.getOrCreateAppFolder(
          validToken,
          'Applications',
          rootFolderId,
        );
        const parentFolderId = await provider.getOrCreateAppFolder(
          validToken,
          folderName,
          appsFolderId,
        );
        creds.appFolderId = parentFolderId;

        descriptor = await provider.upload(
          {
            name: safeFilename,
            buffer,
            mimeType: 'text/markdown',
          },
          creds,
        );
      } catch (driveErr) {
        this.logger.warn(
          `Google Drive upload failed for user ${userId} (${driveErr instanceof Error ? driveErr.message : String(driveErr)}). Falling back to local storage.`,
        );
        const localProvider = this.storageRegistry.get('local');
        descriptor = await localProvider.upload(
          {
            name: safeFilename,
            buffer,
            mimeType: 'text/markdown',
          },
          undefined,
        );
      }
    } else {
      descriptor = await provider.upload(
        {
          name: safeFilename,
          buffer,
          mimeType: 'text/markdown',
        },
        creds,
      );
    }

    try {
      const existingDoc = await this.prisma.userDocument.findFirst({
        where: {
          userId,
          title: safeFilename,
          type: 'career_strategy',
        },
      });

      if (existingDoc) {
        await this.prisma.userDocument.update({
          where: { id: existingDoc.id },
          data: {
            storageProvider: descriptor.storageProvider,
            storageKey: descriptor.storageKey,
            storageLocation: descriptor.storageLocation,
            fileName: descriptor.fileName,
            fileSize: descriptor.fileSize,
            fileHash: descriptor.fileHash,
            webViewUrl: descriptor.webViewUrl,
            extractedText: markdownContent,
            lastSyncedAt: new Date(),
          },
        });
      } else {
        await this.prisma.userDocument.create({
          data: {
            userId,
            type: 'career_strategy',
            title: safeFilename,
            targetRole: job.title,
            isPrimary: false,
            storageProvider: descriptor.storageProvider,
            storageKey: descriptor.storageKey,
            storageLocation: descriptor.storageLocation,
            fileName: descriptor.fileName,
            mimeType: 'text/markdown',
            fileSize: descriptor.fileSize,
            fileHash: descriptor.fileHash,
            webViewUrl: descriptor.webViewUrl,
            extractedText: markdownContent,
          },
        });
      }
    } catch (docErr) {
      this.logger.warn(`Could not register UserDocument for strategy report: ${docErr}`);
    }

    return {
      storageProvider: descriptor.storageProvider,
      storageKey: descriptor.storageKey,
      webViewUrl: descriptor.webViewUrl,
    };
  }

  private parseGroundedSkillList(
    raw: string | null | undefined,
    jdText: string,
    excludeLower?: Set<string>,
  ): string[] {
    if (!raw) return [];

    let items: string[] = [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        items = parsed.map((v) => String(v).trim()).filter(Boolean);
      }
    } catch {
      items = raw
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
    }

    const seen = new Set<string>();
    const hasJdText = jdText.trim().length > 0;
    const result: string[] = [];
    for (const item of items) {
      const lower = item.toLowerCase();
      if (seen.has(lower) || excludeLower?.has(lower)) {
        continue;
      }
      if (hasJdText && !isSkillEvidencedInText(jdText, item)) {
        continue;
      }
      seen.add(lower);
      result.push(item);
    }
    return result;
  }
}
