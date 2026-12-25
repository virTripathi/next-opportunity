import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../storage/prisma.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import {
  GoogleOAuthPurpose,
  OAUTH_NONCE_STORE,
  OAuthNonceStore,
} from '../common/crypto/oauth-state.util';
import { AppConfig } from '../config/configuration';
import { RequestContext } from '../common/context/request-context';
import { ByokKeyRequiredException } from '../common/errors';
import { invokeLlmWithHttpErrors } from '../common/llm/llm-error.util';
import { DocumentIntelligenceService } from './extraction/document-intelligence.service';
import { ProfileService } from '../profile/profile.service';
import { PreferencesService } from '../preferences/preferences.service';
import { AutofillSyncService } from '../autofill/autofill-sync.service';
import { DocumentExtractionResult } from '@runglane/shared-types';
import { assertSupportedDocumentFormat } from './extraction/document-format.util';
import { ApplyExtractionDto, ApplyExtractionResponseDto } from './dto/extraction.dto';
import {
  CreateDocumentInput,
  CreateDocumentSchema,
  LinkDriveDocumentDto,
  SaveStorageAccountDto,
  UploadDocumentDto,
} from './dto/documents.dto';
import { DriveAccountService } from './drive-account.service';

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);
  private readonly driveAccounts: DriveAccountService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storageRegistry: StorageProviderRegistry,
    private readonly configService: ConfigService<AppConfig, true>,
    @Optional() private readonly documentIntelligence?: DocumentIntelligenceService,
    @Optional() private readonly profileService?: ProfileService,
    @Optional() private readonly preferencesService?: PreferencesService,
    @Optional() private readonly autofillSyncService?: AutofillSyncService,
    @Optional() @Inject(OAUTH_NONCE_STORE) nonceStore?: OAuthNonceStore,
    @Optional() driveAccountService?: DriveAccountService,
  ) {
    this.driveAccounts =
      driveAccountService ??
      new DriveAccountService(prisma, storageRegistry, configService, nonceStore);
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

  /**
   * Uploads a document via the active storage provider (Google Drive or Local)
   * and saves the document record with pre-extracted text.
   */
  async uploadDocument(
    userId: string,
    input: UploadDocumentDto,
    file: { name: string; buffer: Buffer; mimeType: string },
  ) {
    await this.driveAccounts.ensureUserProfile(userId);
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
    this.driveAccounts.assertProviderConnected(providerName, creds);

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
    let extractionError: string | undefined;
    let extractedText = '';
    try {
      extractedText = await provider.extractText(descriptor.storageKey, descriptor.mimeType, creds);
    } catch (err) {
      extractionError = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Could not extract text during upload for "${file.name}": ${err}`);
    }

    const createdDoc = await this.createStoredDocument({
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
    }).catch(async (error) => {
      try {
        await provider.delete(descriptor.storageKey, creds);
      } catch (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          'Document persistence and uploaded file cleanup failed',
        );
      }
      throw error;
    });

    const hasByok = Boolean(RequestContext.getByokCredentials());
    if (
      !input.skipAutoSync &&
      input.type === 'cv' &&
      extractedText.trim().length > 0 &&
      (hasByok || (await this.canUseFreeCvExtraction(userId)))
    ) {
      return this.withAutoSync(createdDoc, extractedText);
    }
    return extractionError ? { ...createdDoc, extractionError } : createdDoc;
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
    this.driveAccounts.assertProviderConnected(doc.storageProvider, creds);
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

    return this.syncCvTextToAutofill(userId, text);
  }

  private isServerLlmConfigured(): boolean {
    const provider = this.configService.get('RANKING_PROVIDER', { infer: true });
    if (provider === 'gemini') {
      return Boolean(this.configService.get('GEMINI_API_KEY', { infer: true })?.trim());
    }
    return provider === 'ollama';
  }

  private async canUseFreeCvExtraction(userId: string): Promise<boolean> {
    if (typeof this.prisma.user?.findUnique !== 'function') {
      return true;
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { freeCvExtractionUsedAt: true },
    });
    return !user?.freeCvExtractionUsedAt;
  }

  /**
   * Executes CV extraction with user BYOK credentials when present, or atomically consumes the
   * user's one-time server-sponsored first CV extraction allowance. Subsequent CV extractions
   * without BYOK fail fast with 428 BYOK_KEY_REQUIRED instead of falling back to heuristics.
   */
  private async runWithCvExtractionAccess<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const byok = RequestContext.getByokCredentials();
    if (byok) {
      return invokeLlmWithHttpErrors(this.logger, byok.provider, 'Resume extraction', fn);
    }

    if (
      typeof this.prisma.user?.findUnique !== 'function' ||
      typeof this.prisma.user?.updateMany !== 'function'
    ) {
      return invokeLlmWithHttpErrors(this.logger, 'server', 'Resume extraction', fn);
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { freeCvExtractionUsedAt: true },
    });

    if (existing?.freeCvExtractionUsedAt) {
      throw new ByokKeyRequiredException(
        'Your included first resume extraction has already been used. Add your AI key to extract skills and profile details from this resume.',
      );
    }

    const serverLlmConfigured = this.isServerLlmConfigured();
    const claimedAt = new Date();
    const claim = await this.prisma.user.updateMany({
      where: { id: userId, freeCvExtractionUsedAt: null },
      data: { freeCvExtractionUsedAt: claimedAt },
    });
    if (claim.count === 0) {
      throw new ByokKeyRequiredException(
        'Your included first resume extraction has already been used. Add your AI key to extract skills and profile details from this resume.',
      );
    }

    const releaseClaim = async () => {
      await this.prisma.user
        .updateMany({
          where: { id: userId, freeCvExtractionUsedAt: claimedAt },
          data: { freeCvExtractionUsedAt: null },
        })
        .catch((rollbackErr) => {
          this.logger.warn(`Failed to release free CV extraction claim: ${rollbackErr}`);
        });
    };

    const baseStore = RequestContext.getStore() ?? {
      traceId: RequestContext.generateTraceId('doc'),
      source: 'http' as const,
      userId,
    };

    try {
      return await invokeLlmWithHttpErrors(
        this.logger,
        serverLlmConfigured ? 'server' : 'heuristic',
        'Resume extraction',
        () =>
          RequestContext.run(
            {
              ...baseStore,
              allowServerLlmFallback: serverLlmConfigured,
            },
            fn,
          ),
      );
    } catch (err) {
      await releaseClaim();
      throw err;
    }
  }

  private async withAutoSync<T extends { userId: string }>(doc: T, text: string) {
    try {
      await this.syncCvTextToAutofill(doc.userId, text);
      return doc;
    } catch (err) {
      const extractionError = err instanceof Error ? err.message : String(err);
      this.logger.warn('CV stored but automatic extraction failed');
      return { ...doc, extractionError };
    }
  }

  private async syncCvTextToAutofill(userId: string, text: string) {
    if (!this.documentIntelligence || !this.autofillSyncService)
      throw new Error('CV extraction unavailable');
    const extracted = await this.runWithCvExtractionAccess(userId, () =>
      this.documentIntelligence!.extract(text),
    );
    return this.autofillSyncService.syncFromExtraction(userId, extracted.data);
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
    await this.driveAccounts.ensureUserProfile(userId);
    const provider = this.storageRegistry.get('google_drive');
    const creds = await this.getDecryptedCredentials(userId, 'google_drive');

    let extractedText = input.extractedText ?? '';
    if (!extractedText) {
      this.driveAccounts.assertProviderConnected('google_drive', creds);
      try {
        extractedText = await provider.extractText(input.driveFileId, input.driveMimeType, creds);
      } catch (err) {
        this.logger.warn(`Could not extract text for Drive file "${input.driveFileId}": ${err}`);
      }
    }

    const linkedDoc = await this.createStoredDocument({
      userId,
      type: input.type,
      title: input.title,
      targetRole: input.targetRole,
      isPrimary: input.isPrimary,
      storageProvider: 'google_drive',
      storageKey: input.driveFileId,
      fileName: input.driveFileName,
      mimeType: input.driveMimeType,
      webViewUrl: input.webViewLink ?? `https://drive.google.com/file/d/${input.driveFileId}/view`,
      extractedText: extractedText || null,
    });

    const hasByok = Boolean(RequestContext.getByokCredentials());
    if (
      input.type === 'cv' &&
      extractedText.trim().length > 0 &&
      (hasByok || (await this.canUseFreeCvExtraction(userId)))
    ) {
      return this.withAutoSync(linkedDoc, extractedText);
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
    this.driveAccounts.assertProviderConnected(doc.storageProvider, creds);

    const latestText = await provider.extractText(doc.storageKey, doc.mimeType, creds);

    return this.prisma.userDocument.update({
      where: { id },
      data: {
        extractedText: latestText,
        lastSyncedAt: new Date(),
      },
    });
  }

  private async replacePrimary<T>(
    userId: string,
    type: string,
    save: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize replacements even when there is no primary document yet.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      await tx.userDocument.updateMany({
        where: { userId, type, isPrimary: true },
        data: { isPrimary: false },
      });
      return save(tx);
    });
  }

  private createStoredDocument(data: Prisma.UserDocumentUncheckedCreateInput) {
    return data.isPrimary
      ? this.replacePrimary(data.userId, data.type, (tx) => tx.userDocument.create({ data }))
      : this.prisma.userDocument.create({ data });
  }

  async setPrimaryDocument(id: string) {
    const doc = await this.getDocumentById(id);
    return this.replacePrimary(doc.userId, doc.type, (tx) =>
      tx.userDocument.update({ where: { id }, data: { isPrimary: true } }),
    );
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
    return this.driveAccounts.getGoogleAuthUrl(userId, returnUrl, redirectUri);
  }

  decryptOAuthState(
    state: string,
  ): { userId?: string; returnUrl?: string; purpose?: GoogleOAuthPurpose } | null {
    return this.driveAccounts.decryptOAuthState(state);
  }

  async handleGoogleOAuthCallback(userId: string, code: string, redirectUri?: string) {
    return this.driveAccounts.handleGoogleOAuthCallback(userId, code, redirectUri);
  }

  async saveStorageAccount(userId: string, input: SaveStorageAccountDto) {
    return this.driveAccounts.saveStorageAccount(userId, input);
  }

  async listStorageAccounts(userId: string) {
    return this.driveAccounts.listStorageAccounts(userId);
  }

  async getDecryptedCredentials(
    userId: string,
    provider: string,
  ): Promise<Record<string, unknown> | undefined> {
    return this.driveAccounts.getDecryptedCredentials(userId, provider);
  }

  async disconnectStorageAccount(userId: string, provider: string) {
    return this.driveAccounts.disconnectStorageAccount(userId, provider);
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
    syncAutofill = false,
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

    const runExtract = async () => {
      if (
        syncAutofill &&
        this.autofillSyncService &&
        typeof this.documentIntelligence!.extractAndReconcileWithRaw === 'function'
      ) {
        const { result: extractionResult, rawData } =
          await this.documentIntelligence!.extractAndReconcileWithRaw(
            text,
            { profile, preferences },
            { documentId: doc.id, documentTitle: doc.title },
          );
        if (text.trim().length > 0) {
          await this.autofillSyncService.syncFromExtraction(userId, rawData);
        }
        return extractionResult;
      }

      return this.documentIntelligence!.extractAndReconcile(
        text,
        { profile, preferences },
        { documentId: doc.id, documentTitle: doc.title },
      );
    };

    const result =
      text.trim().length > 0
        ? await this.runWithCvExtractionAccess(userId, runExtract)
        : await runExtract();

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

    const runPreview = () =>
      this.documentIntelligence!.extractAndReconcile(
        text,
        { profile, preferences },
        { documentTitle: title || 'Parse Preview' },
      );

    return text.trim().length > 0
      ? this.runWithCvExtractionAccess(userId, runPreview)
      : runPreview();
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
}
