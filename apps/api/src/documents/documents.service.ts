import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../storage/prisma.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { StorageFileDescriptor } from './contracts/storage-provider.interface';
import {
  GoogleDriveStorageProvider,
  GoogleDriveCredentials,
} from './storage/google-drive.storage-provider';
import { EncryptionUtil } from '../common/crypto/encryption';
import {
  buildEncryptedOAuthState,
  GoogleOAuthPurpose,
  OAUTH_NONCE_STORE,
  OAuthNonceStore,
  parseEncryptedOAuthState,
} from '../common/crypto/oauth-state.util';
import { AppConfig } from '../config/configuration';
import { HttpClientError } from '../common/http/http-client.service';
import { formatGoogleUpstreamError } from '../common/http/google-error.util';
import { extractSalaryFromText, inferWorkMode, stripHtml } from '../common/text-utils';
import { isSkillEvidencedInText } from '../ranking/funnel/job-skill-extractor';
import { DocumentIntelligenceService } from './extraction/document-intelligence.service';
import { ProfileService } from '../profile/profile.service';
import { PreferencesService } from '../preferences/preferences.service';
import { AutofillSyncService } from '../autofill/autofill-sync.service';
import { DocumentExtractionResult } from '@next-opportunity/shared-types';
import { assertSupportedDocumentFormat } from './extraction/document-format.util';
import { ApplyExtractionDto, ApplyExtractionResponseDto } from './dto/extraction.dto';
import {
  CreateDocumentInput,
  CreateDocumentSchema,
  LinkDriveDocumentDto,
  SaveStorageAccountDto,
  UploadDocumentDto,
} from './dto/documents.dto';

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storageRegistry: StorageProviderRegistry,
    private readonly configService: ConfigService<AppConfig, true>,
    @Optional() private readonly documentIntelligence?: DocumentIntelligenceService,
    @Optional() private readonly profileService?: ProfileService,
    @Optional() private readonly preferencesService?: PreferencesService,
    @Optional() private readonly autofillSyncService?: AutofillSyncService,
    @Optional() @Inject(OAUTH_NONCE_STORE) private readonly nonceStore?: OAuthNonceStore,
  ) {}

  private get encryptionKey(): string {
    return this.configService.get('ENCRYPTION_KEY', { infer: true });
  }

  // ---------------------------------------------------------------------------
  // User Documents
  // ---------------------------------------------------------------------------

  async listDocuments(userId: string, type?: string) {
    return this.prisma.userDocument.findMany({
      where: {
        userId,
        ...(type ? { type } : {}),
      },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getDocumentById(id: string) {
    const doc = await this.prisma.userDocument.findUnique({
      where: { id },
    });
    if (!doc) {
      throw new NotFoundException(`Document with ID "${id}" not found`);
    }
    return doc;
  }

  private async ensureUserProfile(userId: string) {
    const existing = await this.prisma.userProfile.findUnique({ where: { id: userId } });
    if (!existing) {
      await this.prisma.userProfile.create({
        data: {
          id: userId,
          name: 'Candidate',
          headline: 'Software Engineer',
          targetWorkTypes: JSON.stringify(['full_time', 'b2b']),
          targetWorkModes: JSON.stringify(['remote']),
          targetSeniority: JSON.stringify(['senior']),
        },
      });
    }
  }

  /**
   * Uploads a document via the active storage provider (Google Drive or Local)
   * and saves the document record with pre-extracted text.
   */
  async uploadDocument(
    userId: string,
    input: UploadDocumentDto,
    file: { name: string; buffer: Buffer; mimeType: string },
  ) {
    await this.ensureUserProfile(userId);
    assertSupportedDocumentFormat({
      fileName: file.name,
      mimeType: file.mimeType,
      buffer: file.buffer,
    });

    const defaultProvider =
      this.configService.get('DEFAULT_STORAGE_PROVIDER', { infer: true }) ?? 'google_drive';
    const providerName = input.storageProvider ?? defaultProvider;

    const provider = this.storageRegistry.get(providerName);
    const creds = await this.getDecryptedCredentials(userId, providerName);
    this.assertProviderConnected(providerName, creds);

    // 1. Upload to storage
    const descriptor = await provider.upload(
      {
        name: file.name,
        buffer: file.buffer,
        mimeType: file.mimeType,
      },
      creds,
    );

    // 2. Extract text for prompt/ranking context
    let extractedText = '';
    try {
      extractedText = await provider.extractText(descriptor.storageKey, descriptor.mimeType, creds);
    } catch (err) {
      this.logger.warn(`Could not extract text during upload for "${file.name}": ${err}`);
    }

    // 3. Unset existing primary if this is primary
    if (input.isPrimary) {
      await this.prisma.userDocument.updateMany({
        where: { userId, type: input.type },
        data: { isPrimary: false },
      });
    }

    // 4. Persist record
    const createdDoc = await this.prisma.userDocument.create({
      data: {
        userId,
        type: input.type,
        title: input.title,
        targetRole: input.targetRole,
        isPrimary: input.isPrimary,
        storageProvider: descriptor.storageProvider,
        storageKey: descriptor.storageKey,
        storageLocation: descriptor.storageLocation,
        fileName: descriptor.fileName,
        mimeType: descriptor.mimeType,
        fileSize: descriptor.fileSize,
        fileHash: descriptor.fileHash,
        webViewUrl: descriptor.webViewUrl,
        storageMetadata: JSON.stringify(descriptor.storageMetadata ?? {}),
        extractedText: extractedText || null,
      },
    });

    if (input.type === 'cv' && extractedText.trim().length > 0) {
      await this.syncCvTextToAutofill(userId, extractedText);
    }

    return createdDoc;
  }

  async downloadDocumentFile(
    userId: string,
    documentId: string,
  ): Promise<{ buffer: Buffer; fileName: string; mimeType: string }> {
    const doc = await this.getDocumentById(documentId);
    if (doc.userId !== userId) {
      throw new ForbiddenException('Access denied: document belongs to another user');
    }
    const provider = this.storageRegistry.get(doc.storageProvider);
    const creds = await this.getDecryptedCredentials(userId, doc.storageProvider);
    this.assertProviderConnected(doc.storageProvider, creds);
    const buffer = await provider.download(doc.storageKey, creds);
    return {
      buffer,
      fileName: doc.fileName,
      mimeType: doc.mimeType || 'application/pdf',
    };
  }

  async syncCvToAutofillProfile(userId: string, documentId?: string) {
    const targetDoc = documentId
      ? await this.getDocumentById(documentId)
      : await this.prisma.userDocument.findFirst({
          where: { userId, type: 'cv' },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
        });

    if (!targetDoc) {
      throw new NotFoundException('No uploaded CV found to sync');
    }
    if (targetDoc.userId !== userId) {
      throw new ForbiddenException('Access denied: document belongs to another user');
    }

    let text = targetDoc.extractedText || '';
    if (!text.trim()) {
      const synced = await this.syncDocument(targetDoc.id);
      text = synced.extractedText || '';
    }
    if (!text.trim()) {
      throw new NotFoundException('CV has no readable text to parse');
    }

    return this.syncCvTextToAutofill(userId, text, true);
  }

  private async syncCvTextToAutofill(userId: string, text: string, throwOnError = false) {
    if (!this.documentIntelligence || !this.autofillSyncService) {
      return null;
    }
    try {
      const extracted = await this.documentIntelligence.extract(text);
      if (!extracted?.data) return null;
      return await this.autofillSyncService.syncFromExtraction(userId, extracted.data);
    } catch (err) {
      if (throwOnError) throw err;
      this.logger.warn(`Auto-sync CV to autofill skipped after upload: ${err}`);
      return null;
    }
  }

  /**
   * Creates a new document from textual content or base64 file data,
   * uploads it to the active storage provider (e.g. Google Drive), extracts text, and links it in DB.
   */
  async createDocument(userId: string, rawInput: CreateDocumentInput) {
    const input = CreateDocumentSchema.parse(rawInput);
    let buffer: Buffer;
    let fileName = input.fileName;
    const mimeType = input.mimeType || 'text/markdown';

    if (input.fileBase64) {
      buffer = Buffer.from(input.fileBase64, 'base64');
      if (!fileName) {
        fileName = `${input.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.bin`;
      }
    } else {
      buffer = Buffer.from(input.content ?? '', 'utf-8');
      if (!fileName) {
        const ext =
          mimeType === 'text/plain' ? '.txt' : mimeType === 'application/pdf' ? '.pdf' : '.md';
        fileName = `${input.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}${ext}`;
      }
    }

    return this.uploadDocument(
      userId,
      {
        type: input.type,
        title: input.title,
        targetRole: input.targetRole,
        isPrimary: input.isPrimary,
        storageProvider: input.storageProvider,
      },
      {
        name: fileName,
        buffer,
        mimeType,
      },
    );
  }

  /**
   * Links an existing document from the user's Google Drive (e.g. chosen via Google Drive Picker).
   */
  async linkDriveDocument(userId: string, input: LinkDriveDocumentDto) {
    await this.ensureUserProfile(userId);
    const provider = this.storageRegistry.get('google_drive');
    const creds = await this.getDecryptedCredentials(userId, 'google_drive');

    let extractedText = input.extractedText ?? '';
    if (!extractedText) {
      this.assertProviderConnected('google_drive', creds);
      try {
        extractedText = await provider.extractText(input.driveFileId, input.driveMimeType, creds);
      } catch (err) {
        this.logger.warn(`Could not extract text for Drive file "${input.driveFileId}": ${err}`);
      }
    }

    if (input.isPrimary) {
      await this.prisma.userDocument.updateMany({
        where: { userId, type: input.type },
        data: { isPrimary: false },
      });
    }

    const linkedDoc = await this.prisma.userDocument.create({
      data: {
        userId,
        type: input.type,
        title: input.title,
        targetRole: input.targetRole,
        isPrimary: input.isPrimary,
        storageProvider: 'google_drive',
        storageKey: input.driveFileId,
        fileName: input.driveFileName,
        mimeType: input.driveMimeType,
        webViewUrl:
          input.webViewLink ?? `https://drive.google.com/file/d/${input.driveFileId}/view`,
        extractedText: extractedText || null,
      },
    });

    if (input.type === 'cv' && extractedText.trim().length > 0) {
      await this.syncCvTextToAutofill(userId, extractedText);
    }

    return linkedDoc;
  }

  /**
   * Re-syncs latest text from Google Drive or Local storage for an existing document.
   */
  async syncDocument(id: string) {
    const doc = await this.getDocumentById(id);
    const provider = this.storageRegistry.get(doc.storageProvider);
    const creds = await this.getDecryptedCredentials(doc.userId, doc.storageProvider);
    this.assertProviderConnected(doc.storageProvider, creds);

    const latestText = await provider.extractText(doc.storageKey, doc.mimeType, creds);

    return this.prisma.userDocument.update({
      where: { id },
      data: {
        extractedText: latestText,
        lastSyncedAt: new Date(),
      },
    });
  }

  async setPrimaryDocument(id: string) {
    const doc = await this.getDocumentById(id);
    await this.prisma.userDocument.updateMany({
      where: { userId: doc.userId, type: doc.type },
      data: { isPrimary: false },
    });

    return this.prisma.userDocument.update({
      where: { id },
      data: { isPrimary: true },
    });
  }

  async deleteDocument(id: string, deleteFromStorage = false) {
    const doc = await this.getDocumentById(id);

    if (deleteFromStorage) {
      try {
        const provider = this.storageRegistry.get(doc.storageProvider);
        const creds = await this.getDecryptedCredentials(doc.userId, doc.storageProvider);
        await provider.delete(doc.storageKey, creds);
      } catch (err) {
        this.logger.warn(`Could not delete file from ${doc.storageProvider}: ${err}`);
      }
    }

    return this.prisma.userDocument.delete({
      where: { id },
    });
  }

  // ---------------------------------------------------------------------------
  // Google OAuth Flow
  // ---------------------------------------------------------------------------

  async getGoogleAuthUrl(
    userId?: string,
    returnUrl?: string,
    redirectUri?: string,
  ): Promise<string> {
    const googleProvider = this.storageRegistry.get('google_drive') as GoogleDriveStorageProvider;
    const state =
      userId || returnUrl
        ? buildEncryptedOAuthState(
            { userId, returnUrl, purpose: 'google_drive' },
            this.encryptionKey,
          )
        : undefined;
    return googleProvider.getAuthorizationUrl(redirectUri, state);
  }

  decryptOAuthState(
    state: string,
  ): { userId?: string; returnUrl?: string; purpose?: GoogleOAuthPurpose } | null {
    const parsed = parseEncryptedOAuthState(state, this.encryptionKey, this.nonceStore);
    if (!parsed) {
      this.logger.warn('Failed to decrypt or verify OAuth state');
      return null;
    }
    return parsed;
  }

  async handleGoogleOAuthCallback(userId: string, code: string, redirectUri?: string) {
    const googleProvider = this.storageRegistry.get('google_drive') as GoogleDriveStorageProvider;
    const authResult = await googleProvider.exchangeAuthCode(code, redirectUri);

    await this.ensureUserProfile(userId);

    const account = await this.saveStorageAccount(userId, {
      provider: 'google_drive',
      accountIdentifier: authResult.email,
      isDefault: true,
      credentials: {
        accessToken: authResult.accessToken,
        refreshToken: authResult.refreshToken,
        tokenExpiry: authResult.tokenExpiry,
        appFolderId: authResult.appFolderId,
      },
    });

    return {
      status: 'success',
      message: `Google Drive account "${authResult.email}" successfully connected! App folder "NextOpportunity" initialized.`,
      account,
    };
  }

  // ---------------------------------------------------------------------------
  // Storage Accounts & Credentials
  // ---------------------------------------------------------------------------

  async saveStorageAccount(userId: string, input: SaveStorageAccountDto) {
    await this.ensureUserProfile(userId);

    const encrypted = EncryptionUtil.encrypt(JSON.stringify(input.credentials), this.encryptionKey);

    if (input.isDefault) {
      await this.prisma.userStorageAccount.updateMany({
        where: { userId, provider: input.provider },
        data: { isDefault: false },
      });
    }

    return this.prisma.userStorageAccount.upsert({
      where: {
        userId_provider_accountIdentifier: {
          userId,
          provider: input.provider,
          accountIdentifier: input.accountIdentifier,
        },
      },
      create: {
        userId,
        provider: input.provider,
        accountIdentifier: input.accountIdentifier,
        isDefault: input.isDefault,
        credentialsEncrypted: encrypted,
      },
      update: {
        isDefault: input.isDefault,
        credentialsEncrypted: encrypted,
      },
      select: {
        id: true,
        userId: true,
        provider: true,
        accountIdentifier: true,
        isDefault: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listStorageAccounts(userId: string) {
    return this.prisma.userStorageAccount.findMany({
      where: { userId },
      select: {
        id: true,
        userId: true,
        provider: true,
        accountIdentifier: true,
        isDefault: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  private assertProviderConnected(providerName: string, creds?: Record<string, unknown>): void {
    if (providerName === 'google_drive' && !creds) {
      throw new BadRequestException(
        'Google Drive is not connected. Connect Google Drive in Profile -> Connections or use local storage.',
      );
    }
  }

  async getDecryptedCredentials(
    userId: string,
    provider: string,
  ): Promise<Record<string, unknown> | undefined> {
    const account = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider, isDefault: true },
    });

    if (!account) {
      return undefined;
    }

    try {
      const decrypted = EncryptionUtil.decrypt(account.credentialsEncrypted, this.encryptionKey);
      const parsed = JSON.parse(decrypted) as Record<string, unknown>;
      return {
        ...parsed,
        _accountId: account.id,
        _userId: account.userId,
      };
    } catch (err) {
      this.logger.error(`Failed to decrypt credentials for provider ${provider}: ${err}`);
      return undefined;
    }
  }

  async disconnectStorageAccount(userId: string, provider: string) {
    const account = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider },
    });
    if (!account) {
      throw new NotFoundException(`No connected storage account found for provider "${provider}"`);
    }

    if (provider === 'google_drive') {
      try {
        const creds = await this.getDecryptedCredentials(userId, provider);
        const token =
          (creds as GoogleDriveCredentials | undefined)?.refreshToken ||
          (creds as GoogleDriveCredentials | undefined)?.accessToken;
        if (token) {
          const googleProvider = this.storageRegistry.get(
            'google_drive',
          ) as GoogleDriveStorageProvider;
          await googleProvider.revokeToken(token);
        }
      } catch (err) {
        this.logger.warn(`Could not revoke credentials for provider ${provider}: ${err}`);
      }
    }

    await this.prisma.userStorageAccount.deleteMany({
      where: { userId, provider },
    });

    return {
      status: 'success',
      message: `Storage account "${provider}" successfully disconnected and revoked.`,
    };
  }

  // ---------------------------------------------------------------------------
  // Document Intelligence & Two-Step Approval Flow
  // ---------------------------------------------------------------------------

  /**
   * Parses an existing document, extracts skills and entities via hybrid pipeline,
   * computes diff against candidate's profile/preferences, and optionally auto-applies changes.
   */
  async extractDocument(
    userId: string,
    documentId: string,
    autoApply = false,
  ): Promise<DocumentExtractionResult> {
    const doc = await this.getDocumentById(documentId);
    if (doc.userId !== userId) {
      throw new ForbiddenException('Access denied: document belongs to another user');
    }

    let text = doc.extractedText;
    if (!text || text.trim().length === 0) {
      const synced = await this.syncDocument(documentId);
      text = synced.extractedText ?? '';
    }

    if (!this.documentIntelligence) {
      throw new Error('DocumentIntelligenceService is not configured in DocumentsService');
    }

    const profile = this.profileService ? await this.profileService.getProfile(userId) : null;
    const preferences = this.preferencesService
      ? await this.preferencesService.findOrCreateForUser(userId)
      : null;

    const result = await this.documentIntelligence.extractAndReconcile(
      text,
      { profile, preferences },
      { documentId: doc.id, documentTitle: doc.title },
    );

    if (autoApply) {
      await this.applyExtraction(userId, documentId, {
        selectedSkills: result.diff.skillsToAdd,
        selectedTitles: result.diff.titlesToAdd,
        selectedSeniority: result.diff.suggestedSeniority,
        selectedWorkModes: result.diff.suggestedWorkModes,
        headline: result.headline,
        bioSummary: result.bioSummary,
        updateHeadlineAndBio: false,
        syncSearchPreferences: true,
      });
    }

    return result;
  }

  /**
   * Ad-hoc document text parse preview without persisting document to database.
   */
  async parsePreview(
    userId: string,
    text: string,
    title?: string,
  ): Promise<DocumentExtractionResult> {
    if (!this.documentIntelligence) {
      throw new Error('DocumentIntelligenceService is not configured in DocumentsService');
    }

    const profile = this.profileService ? await this.profileService.getProfile(userId) : null;
    const preferences = this.preferencesService
      ? await this.preferencesService.findOrCreateForUser(userId)
      : null;

    return this.documentIntelligence.extractAndReconcile(
      text,
      { profile, preferences },
      { documentTitle: title || 'Parse Preview' },
    );
  }

  /**
   * Applies candidate-approved extracted entities to UserProfile and SearchPreferences.
   */
  async applyExtraction(
    userId: string,
    documentId: string,
    input: ApplyExtractionDto,
  ): Promise<ApplyExtractionResponseDto> {
    const doc = await this.getDocumentById(documentId);
    if (doc.userId !== userId) {
      throw new ForbiddenException('Access denied: document belongs to another user');
    }

    if (!this.profileService) {
      throw new Error('ProfileService is not configured in DocumentsService');
    }

    const profile = await this.profileService.getProfile(userId);

    // 1. Merge Skills into UserProfile
    const currentSkills: Array<{ name: string; years?: number; level?: string }> = Array.isArray(
      profile.skills,
    )
      ? [...profile.skills]
      : [];
    const skillMap = new Map<string, { name: string; years?: number; level?: string }>();
    for (const s of currentSkills) {
      skillMap.set(s.name.toLowerCase(), { ...s });
    }

    let skillsAddedCount = 0;
    let skillsUpdatedCount = 0;

    for (const selected of input.selectedSkills ?? []) {
      const key = selected.name.toLowerCase();
      if (skillMap.has(key)) {
        const existing = skillMap.get(key)!;
        let updated = false;
        if (selected.years !== undefined && (!existing.years || selected.years > existing.years)) {
          existing.years = selected.years;
          updated = true;
        }
        if (updated) skillsUpdatedCount++;
      } else {
        skillMap.set(key, {
          name: selected.name,
          years: selected.years,
        });
        skillsAddedCount++;
      }
    }

    const mergedSkills = Array.from(skillMap.values());

    // 2. Merge Target Titles into UserProfile
    const currentTitles: string[] = Array.isArray(profile.targetTitles) ? profile.targetTitles : [];
    const titleSet = new Set(currentTitles.map((t) => t.toLowerCase()));
    const mergedTitles = [...currentTitles];

    for (const t of input.selectedTitles ?? []) {
      if (!titleSet.has(t.toLowerCase())) {
        mergedTitles.push(t);
        titleSet.add(t.toLowerCase());
      }
    }

    // 3. Merge Target Seniority
    const currentSeniority: string[] = Array.isArray(profile.targetSeniority)
      ? profile.targetSeniority
      : [];
    const senioritySet = new Set(currentSeniority.map((s) => s.toLowerCase()));
    const mergedSeniority = [...currentSeniority];

    for (const s of input.selectedSeniority ?? []) {
      if (!senioritySet.has(s.toLowerCase())) {
        mergedSeniority.push(s);
        senioritySet.add(s.toLowerCase());
      }
    }

    // 4. Merge Target Work Modes
    const currentWorkModes: string[] = Array.isArray(profile.targetWorkModes)
      ? profile.targetWorkModes
      : [];
    const workModeSet = new Set(currentWorkModes.map((m) => m.toLowerCase()));
    const mergedWorkModes = [...currentWorkModes];

    for (const m of input.selectedWorkModes ?? []) {
      if (!workModeSet.has(m.toLowerCase())) {
        mergedWorkModes.push(m);
        workModeSet.add(m.toLowerCase());
      }
    }

    // 5. Update Headline and Bio if requested
    let updatedHeadline = profile.headline;
    let updatedBio = profile.bio;
    if (input.updateHeadlineAndBio) {
      if (input.headline) updatedHeadline = input.headline;
      if (input.bioSummary) updatedBio = input.bioSummary;
    }

    // Save updated UserProfile
    const updatedProfile = await this.profileService.upsertProfile(userId, {
      name: profile.name,
      headline: updatedHeadline ?? undefined,
      bio: updatedBio ?? undefined,
      openToRelocation: profile.openToRelocation,
      relocationLocations: profile.relocationLocations,
      needsVisaSponsorship: profile.needsVisaSponsorship,
      citizenship: profile.citizenship ?? undefined,
      targetWorkTypes: profile.targetWorkTypes,
      targetWorkModes: mergedWorkModes as any,
      targetSeniority: mergedSeniority as any,
      targetLocations: profile.targetLocations,
      targetTitles: mergedTitles,
      skills: mergedSkills as any,
      excludedCompanies: profile.excludedCompanies,
      excludedKeywords: profile.excludedKeywords,
    });

    // 6. Import Experiences if requested
    if (input.importExperiences && input.experiences && input.experiences.length > 0) {
      for (const exp of input.experiences) {
        await this.profileService.addExperience(userId, {
          title: exp.title,
          company: exp.company,
          location: exp.location,
          workMode: exp.workMode,
          employmentType: exp.employmentType,
          startDate: exp.startDate,
          endDate: exp.endDate,
          isCurrent: exp.isCurrent,
          summary: exp.summary,
          skills: exp.skills,
          notes: exp.anecdotes,
        });
      }
    }

    // 7. Synchronize SearchPreferences
    let preferencesSynchronized = false;
    if (input.syncSearchPreferences !== false && this.preferencesService) {
      const prefs = await this.preferencesService.findOrCreateForUser(userId);

      const prefSkillsSet = new Set((prefs.skills ?? []).map((s) => s.toLowerCase()));
      const updatedPrefSkills = [...(prefs.skills ?? [])];
      for (const s of input.selectedSkills ?? []) {
        if (!prefSkillsSet.has(s.name.toLowerCase())) {
          updatedPrefSkills.push(s.name);
          prefSkillsSet.add(s.name.toLowerCase());
        }
      }

      const prefTitlesSet = new Set((prefs.targetTitles ?? []).map((t) => t.toLowerCase()));
      const updatedPrefTitles = [...(prefs.targetTitles ?? [])];
      for (const t of input.selectedTitles ?? []) {
        if (!prefTitlesSet.has(t.toLowerCase())) {
          updatedPrefTitles.push(t);
          prefTitlesSet.add(t.toLowerCase());
        }
      }

      const prefSenioritySet = new Set((prefs.seniority ?? []).map((s) => s.toLowerCase()));
      const updatedPrefSeniority = [...(prefs.seniority ?? [])];
      for (const s of input.selectedSeniority ?? []) {
        if (!prefSenioritySet.has(s.toLowerCase())) {
          updatedPrefSeniority.push(s);
          prefSenioritySet.add(s.toLowerCase());
        }
      }

      const prefWorkModesSet = new Set((prefs.workModes ?? []).map((m) => m.toLowerCase()));
      const updatedPrefWorkModes = [...(prefs.workModes ?? [])];
      for (const m of input.selectedWorkModes ?? []) {
        if (!prefWorkModesSet.has(m.toLowerCase())) {
          updatedPrefWorkModes.push(m);
          prefWorkModesSet.add(m.toLowerCase());
        }
      }

      await this.preferencesService.updatePreferences(prefs.id, {
        skills: updatedPrefSkills,
        targetTitles: updatedPrefTitles,
        seniority: updatedPrefSeniority as any,
        workModes: updatedPrefWorkModes as any,
      });

      preferencesSynchronized = true;
    }

    return {
      status: 'success',
      message: 'Extraction successfully applied to profile and search preferences',
      skillsAddedCount,
      skillsUpdatedCount,
      preferencesSynchronized,
      profile: updatedProfile,
    };
  }

  /**
   * Creates or updates a dedicated application workspace folder in the user's storage provider
   * (Google Drive for Community Edition, or Local fallback) containing markdown dossiers for a job.
   */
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

    // 1. Prepare job_overview.md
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

    // 2. Prepare tailored_pitch.md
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

    // 3. Require connected Google Drive account (no silent local fallback)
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
    const rawCreds = (await this.getDecryptedCredentials(userId, 'google_drive')) ?? undefined;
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

  /**
   * Saves an AI-generated career strategy report markdown to the user's storage provider
   * (Google Drive if connected, or Local fallback) and registers it as a UserDocument.
   */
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

    // 1. Resolve storage provider
    const googleAccount = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider: 'google_drive' },
    });

    const providerName = googleAccount ? 'google_drive' : 'local';
    const provider = this.storageRegistry.get(providerName);
    const rawCreds = await this.getDecryptedCredentials(userId, providerName);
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

    // Register or update in UserDocument for candidate document tracking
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
