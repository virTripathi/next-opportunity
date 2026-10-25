import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DocumentsService } from './documents.service';
import { PrismaService } from '../storage/prisma.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { GoogleDriveStorageProvider } from './storage/google-drive.storage-provider';
import { LocalStorageProvider } from './storage/local.storage-provider';
import { DocumentIntelligenceService } from './extraction/document-intelligence.service';
import { ProfileService } from '../profile/profile.service';
import { PreferencesService } from '../preferences/preferences.service';

describe('DocumentsService', () => {
  let service: DocumentsService;
  let localProvider: LocalStorageProvider;
  let module: TestingModule;
  let mockDocIntelligence: jest.Mocked<DocumentIntelligenceService>;
  let mockProfileService: jest.Mocked<ProfileService>;
  let mockPreferencesService: jest.Mocked<PreferencesService>;

  const mockPrisma = {
    userDocument: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    userStorageAccount: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
    },
    userProfile: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  };

  const mockConfig = {
    get: jest.fn((key: string) => {
      if (key === 'ENCRYPTION_KEY') return 'test-encryption-key-32-characters-long!';
      if (key === 'DEFAULT_STORAGE_PROVIDER') return 'local';
      return undefined;
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    mockDocIntelligence = {
      extractAndReconcile: jest.fn(),
      extract: jest.fn(),
    } as unknown as jest.Mocked<DocumentIntelligenceService>;

    mockProfileService = {
      getProfile: jest.fn(),
      upsertProfile: jest.fn(),
      addExperience: jest.fn(),
    } as unknown as jest.Mocked<ProfileService>;

    mockPreferencesService = {
      findOrCreateForUser: jest.fn(),
      updatePreferences: jest.fn(),
    } as unknown as jest.Mocked<PreferencesService>;

    module = await Test.createTestingModule({
      providers: [
        DocumentsService,
        StorageProviderRegistry,
        GoogleDriveStorageProvider,
        LocalStorageProvider,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: ConfigService, useValue: mockConfig },
        { provide: DocumentIntelligenceService, useValue: mockDocIntelligence },
        { provide: ProfileService, useValue: mockProfileService },
        { provide: PreferencesService, useValue: mockPreferencesService },
      ],
    }).compile();

    service = module.get<DocumentsService>(DocumentsService);
    localProvider = module.get<LocalStorageProvider>(LocalStorageProvider);
  });

  describe('uploadDocument', () => {
    it('should upload via storage provider and save document with extracted text', async () => {
      jest.spyOn(localProvider, 'upload').mockResolvedValue({
        storageProvider: 'local',
        storageKey: '123_cv.pdf',
        fileName: 'cv.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
        fileHash: 'sha256-hash',
        webViewUrl: 'file:///path/to/cv.pdf',
      });
      jest.spyOn(localProvider, 'extractText').mockResolvedValue('Extracted CV plain text content');

      mockPrisma.userDocument.create.mockResolvedValue({
        id: 'doc-1',
        userId: 'user-1',
        type: 'cv',
        title: 'Backend CV',
        isPrimary: true,
        storageProvider: 'local',
        storageKey: '123_cv.pdf',
        fileName: 'cv.pdf',
        mimeType: 'application/pdf',
        extractedText: 'Extracted CV plain text content',
      });

      const doc = await service.uploadDocument(
        'user-1',
        {
          type: 'cv',
          title: 'Backend CV',
          isPrimary: true,
          storageProvider: 'local',
        },
        {
          name: 'cv.pdf',
          buffer: Buffer.from('dummy-pdf-content'),
          mimeType: 'application/pdf',
        },
      );

      expect(doc.id).toBe('doc-1');
      expect(mockPrisma.userDocument.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user-1',
            type: 'cv',
            storageKey: '123_cv.pdf',
            extractedText: 'Extracted CV plain text content',
          }),
        }),
      );
    });

    it('should create document from text content and delegate to upload', async () => {
      jest.spyOn(service, 'uploadDocument').mockResolvedValue({
        id: 'doc-created-1',
        userId: 'user-1',
        type: 'cover_letter_draft',
        title: 'Tech Lead Cover Letter',
        isPrimary: false,
        storageProvider: 'google_drive',
        storageKey: 'drive-file-new-1',
        fileName: 'tech_lead_cover_letter.md',
        mimeType: 'text/markdown',
        extractedText: '# Cover letter body',
        createdAt: new Date(),
        updatedAt: new Date(),
        targetRole: 'Tech Lead',
        storageLocation: null,
        fileSize: 100,
        fileHash: null,
        webViewUrl: null,
        storageMetadata: '{}',
        lastSyncedAt: new Date(),
      });

      const res = await service.createDocument('user-1', {
        type: 'cover_letter_draft',
        title: 'Tech Lead Cover Letter',
        content: '# Cover letter body',
      });

      expect(res.id).toBe('doc-created-1');
      expect(service.uploadDocument).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({
          type: 'cover_letter_draft',
          title: 'Tech Lead Cover Letter',
        }),
        expect.objectContaining({
          name: 'tech_lead_cover_letter.md',
          mimeType: 'text/markdown',
        }),
      );
    });
  });

  describe('linkDriveDocument', () => {
    it('should link existing Google Drive file and save record', async () => {
      mockPrisma.userDocument.create.mockResolvedValue({
        id: 'doc-drive-1',
        userId: 'user-1',
        type: 'cv',
        title: 'Google Drive CV',
        isPrimary: true,
        storageProvider: 'google_drive',
        storageKey: 'drive-file-abc-123',
        fileName: 'resume.pdf',
        mimeType: 'application/pdf',
        extractedText: 'Drive extracted text',
      });

      const linked = await service.linkDriveDocument('user-1', {
        type: 'cv',
        title: 'Google Drive CV',
        isPrimary: true,
        driveFileId: 'drive-file-abc-123',
        driveFileName: 'resume.pdf',
        driveMimeType: 'application/pdf',
        extractedText: 'Drive extracted text',
      });

      expect(linked.storageProvider).toBe('google_drive');
      expect(linked.storageKey).toBe('drive-file-abc-123');
    });
  });

  describe('storage accounts', () => {
    it('should encrypt credentials when saving storage account', async () => {
      mockPrisma.userStorageAccount.upsert.mockResolvedValue({
        id: 'acc-1',
        userId: 'user-1',
        provider: 'google_drive',
        accountIdentifier: 'user@gmail.com',
        isDefault: true,
      });

      const acc = await service.saveStorageAccount('user-1', {
        provider: 'google_drive',
        accountIdentifier: 'user@gmail.com',
        isDefault: true,
        credentials: {
          accessToken: 'ya29.secret-token',
          refreshToken: '1//refresh-token',
        },
      });

      expect(acc.accountIdentifier).toBe('user@gmail.com');
      expect(mockPrisma.userStorageAccount.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            credentialsEncrypted: expect.any(String),
          }),
        }),
      );
    });

    it('should exchange Google auth code and automatically save storage account', async () => {
      const googleProvider = module.get<GoogleDriveStorageProvider>(GoogleDriveStorageProvider);
      jest.spyOn(googleProvider, 'exchangeAuthCode').mockResolvedValue({
        accessToken: 'ya29.exchanged-token',
        refreshToken: '1//refresh-token',
        tokenExpiry: new Date(Date.now() + 3600000),
        email: 'virat@gmail.com',
        appFolderId: 'folder-next-opp-123',
      });

      mockPrisma.userStorageAccount.upsert.mockResolvedValue({
        id: 'acc-google-1',
        userId: 'user-1',
        provider: 'google_drive',
        accountIdentifier: 'virat@gmail.com',
        isDefault: true,
      });

      const res = await service.handleGoogleOAuthCallback('user-1', 'auth-code-12345');

      expect(res.status).toBe('success');
      expect(res.account.accountIdentifier).toBe('virat@gmail.com');
      expect(mockPrisma.userStorageAccount.upsert).toHaveBeenCalled();
    });
  });

  describe('Document Intelligence & Extraction Flow', () => {
    const mockExtractionResult = {
      documentId: 'doc-1',
      documentTitle: 'Resume.pdf',
      extractedAt: new Date().toISOString(),
      modelUsed: 'gemini-2.0-flash',
      skills: [
        { name: 'TypeScript', category: 'language' as const, years: 5, level: 'expert' as const },
        { name: 'Go', category: 'language' as const, years: 3, level: 'advanced' as const },
      ],
      targetTitles: ['Senior Backend Engineer'],
      inferredSeniority: ['senior' as const],
      inferredWorkModes: ['remote' as const],
      experiences: [],
      diff: {
        skillsToAdd: [
          { name: 'Go', category: 'language' as const, years: 3, level: 'advanced' as const },
        ],
        skillsExisting: ['TypeScript'],
        titlesToAdd: ['Senior Backend Engineer'],
        titlesExisting: [],
        suggestedSeniority: ['senior' as const],
        suggestedWorkModes: ['remote' as const],
      },
    };

    const mockProfile = {
      id: 'user-1',
      name: 'Test Candidate',
      headline: 'Software Engineer',
      bio: 'Candidate bio',
      openToRelocation: false,
      relocationLocations: [],
      needsVisaSponsorship: false,
      citizenship: 'German',
      targetWorkTypes: ['full_time'],
      targetWorkModes: ['remote'],
      targetSeniority: ['senior'],
      targetLocations: [],
      targetTitles: [],
      skills: [{ name: 'TypeScript', years: 4, level: 'advanced' }],
      excludedCompanies: [],
      excludedKeywords: [],
    };

    const mockPreferences = {
      id: 'pref-1',
      userId: 'user-1',
      name: 'default',
      targetTitles: [],
      skills: ['TypeScript'],
      locations: [],
      workModes: ['remote'],
      seniority: ['senior'],
      excludedCompanies: [],
      excludedKeywords: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    describe('extractDocument', () => {
      it('should parse stored document and compute diff against profile and preferences', async () => {
        mockPrisma.userDocument.findUnique.mockResolvedValue({
          id: 'doc-1',
          userId: 'user-1',
          title: 'Resume.pdf',
          extractedText: 'Resume plain text with Go and TypeScript',
        });

        mockProfileService.getProfile.mockResolvedValue(mockProfile as any);
        mockPreferencesService.findOrCreateForUser.mockResolvedValue(mockPreferences);
        mockDocIntelligence.extractAndReconcile.mockResolvedValue(mockExtractionResult);

        const result = await service.extractDocument('user-1', 'doc-1');

        expect(result).toEqual(mockExtractionResult);
        expect(mockDocIntelligence.extractAndReconcile).toHaveBeenCalledWith(
          'Resume plain text with Go and TypeScript',
          { profile: mockProfile, preferences: mockPreferences },
          { documentId: 'doc-1', documentTitle: 'Resume.pdf' },
        );
      });

      it('should throw ForbiddenException if document belongs to another user', async () => {
        mockPrisma.userDocument.findUnique.mockResolvedValue({
          id: 'doc-1',
          userId: 'other-user',
          title: 'Resume.pdf',
        });

        await expect(service.extractDocument('user-1', 'doc-1')).rejects.toThrow(
          'Access denied: document belongs to another user',
        );
      });

      it('should automatically apply extraction when autoApply is true', async () => {
        mockPrisma.userDocument.findUnique.mockResolvedValue({
          id: 'doc-1',
          userId: 'user-1',
          title: 'Resume.pdf',
          extractedText: 'Resume text',
        });

        mockProfileService.getProfile.mockResolvedValue(mockProfile as any);
        mockPreferencesService.findOrCreateForUser.mockResolvedValue(mockPreferences);
        mockDocIntelligence.extractAndReconcile.mockResolvedValue(mockExtractionResult);
        mockProfileService.upsertProfile.mockResolvedValue(mockProfile as any);

        const result = await service.extractDocument('user-1', 'doc-1', true);

        expect(result).toBeDefined();
        expect(mockProfileService.upsertProfile).toHaveBeenCalled();
        expect(mockPreferencesService.updatePreferences).toHaveBeenCalled();
      });
    });

    describe('parsePreview', () => {
      it('should parse preview text without persisting any document', async () => {
        mockProfileService.getProfile.mockResolvedValue(mockProfile as any);
        mockPreferencesService.findOrCreateForUser.mockResolvedValue(mockPreferences);
        mockDocIntelligence.extractAndReconcile.mockResolvedValue(mockExtractionResult);

        const result = await service.parsePreview('user-1', 'Raw CV markdown...', 'preview.md');

        expect(result).toEqual(mockExtractionResult);
        expect(mockDocIntelligence.extractAndReconcile).toHaveBeenCalledWith(
          'Raw CV markdown...',
          { profile: mockProfile, preferences: mockPreferences },
          { documentTitle: 'preview.md' },
        );
        expect(mockPrisma.userDocument.create).not.toHaveBeenCalled();
      });
    });

    describe('applyExtraction', () => {
      it('should merge approved skills, target titles, and synchronize search preferences', async () => {
        mockPrisma.userDocument.findUnique.mockResolvedValue({
          id: 'doc-1',
          userId: 'user-1',
        });

        mockProfileService.getProfile.mockResolvedValue(mockProfile as any);
        mockPreferencesService.findOrCreateForUser.mockResolvedValue(mockPreferences);
        mockProfileService.upsertProfile.mockResolvedValue({
          ...mockProfile,
          skills: [
            { name: 'TypeScript', years: 6, level: 'expert' },
            { name: 'Go', years: 3, level: 'advanced' },
          ],
          targetTitles: ['Senior Backend Engineer'],
        } as any);

        const res = await service.applyExtraction('user-1', 'doc-1', {
          selectedSkills: [
            { name: 'TypeScript', years: 6, level: 'expert' }, // update existing skill years
            { name: 'Go', years: 3, level: 'advanced' }, // add new skill
          ],
          selectedTitles: ['Senior Backend Engineer'],
          selectedSeniority: ['senior', 'lead'],
          selectedWorkModes: ['remote'],
          syncSearchPreferences: true,
        });

        expect(res.status).toBe('success');
        expect(res.skillsAddedCount).toBe(1);
        expect(res.skillsUpdatedCount).toBe(1);
        expect(res.preferencesSynchronized).toBe(true);

        expect(mockProfileService.upsertProfile).toHaveBeenCalledWith(
          'user-1',
          expect.objectContaining({
            skills: expect.arrayContaining([
              expect.objectContaining({ name: 'TypeScript', years: 6, level: 'expert' }),
              expect.objectContaining({ name: 'Go', years: 3, level: 'advanced' }),
            ]),
            targetTitles: ['Senior Backend Engineer'],
          }),
        );

        expect(mockPreferencesService.updatePreferences).toHaveBeenCalledWith(
          'pref-1',
          expect.objectContaining({
            skills: expect.arrayContaining(['TypeScript', 'Go']),
            targetTitles: ['Senior Backend Engineer'],
          }),
        );
      });
    });
  });
});
