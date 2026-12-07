import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as crypto from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { DocumentsService } from './documents.service';
import { PrismaService } from '../storage/prisma.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { GoogleDriveStorageProvider } from './storage/google-drive.storage-provider';
import { LocalStorageProvider } from './storage/local.storage-provider';
import { DocumentIntelligenceService } from './extraction/document-intelligence.service';
import { ProfileService } from '../profile/profile.service';
import { PreferencesService } from '../preferences/preferences.service';
import { EncryptionUtil } from '../common/crypto/encryption';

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
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    userProfile: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    job: {
      findUnique: jest.fn(),
    },
    jobScore: {
      findFirst: jest.fn(),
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

    it('should reject google_drive upload with BadRequestException when Drive is not connected', async () => {
      mockPrisma.userStorageAccount.findFirst.mockResolvedValue(null);

      await expect(
        service.uploadDocument(
          'user-1',
          {
            type: 'cv',
            title: 'Drive Resume',
            isPrimary: true,
            storageProvider: 'google_drive',
          },
          {
            name: 'cv.pdf',
            buffer: Buffer.from('%PDF-1.4\nResume'),
            mimeType: 'application/pdf',
          },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject unsupported .docx uploads with BadRequestException instead of writing binary bytes', async () => {
      await expect(
        service.uploadDocument(
          'user-1',
          {
            type: 'cv',
            title: 'Word Resume',
            isPrimary: true,
            storageProvider: 'local',
          },
          {
            name: 'resume.docx',
            buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          },
        ),
      ).rejects.toThrow(BadRequestException);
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

    it('should generate HMAC-signed state nonce with TTL and decrypt successfully', async () => {
      const googleProvider = module.get<GoogleDriveStorageProvider>(GoogleDriveStorageProvider);
      jest.spyOn(googleProvider, 'getAuthorizationUrl').mockImplementation((_redirect, state) => {
        return `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`;
      });

      const authUrl = await service.getGoogleAuthUrl('user-123', 'http://localhost:5173/profile');
      expect(authUrl).toContain('state=');

      const urlObj = new URL(authUrl);
      const stateParam = urlObj.searchParams.get('state');
      expect(stateParam).toBeTruthy();

      const decrypted = service.decryptOAuthState(stateParam!);
      expect(decrypted).not.toBeNull();
      expect(decrypted?.userId).toBe('user-123');
      expect(decrypted?.returnUrl).toBe('http://localhost:5173/profile');
    });

    it('should reject expired OAuth state (> 10 minutes)', () => {
      const key = 'test-encryption-key-32-characters-long!';

      const expiredPayload = {
        userId: 'user-123',
        returnUrl: 'http://localhost:5173',
        nonce: 'abcd-1234',
        expiresAt: Date.now() - 60000, // 1 min ago
      };
      const hmac = crypto
        .createHmac('sha256', key)
        .update(
          `${expiredPayload.userId}:${expiredPayload.nonce}:${expiredPayload.expiresAt}:${expiredPayload.returnUrl}`,
        )
        .digest('hex');
      const expiredState = EncryptionUtil.encrypt(
        JSON.stringify({ ...expiredPayload, sig: hmac }),
        key,
      );

      const decrypted = service.decryptOAuthState(expiredState);
      expect(decrypted).toBeNull();
    });

    it('should reject tampered HMAC OAuth state', () => {
      const key = 'test-encryption-key-32-characters-long!';

      const tamperedPayload = {
        userId: 'user-attacker',
        returnUrl: 'http://localhost:5173',
        nonce: 'abcd-1234',
        expiresAt: Date.now() + 600000,
        sig: 'bad-hmac-signature-deadbeef',
      };
      const tamperedState = EncryptionUtil.encrypt(JSON.stringify(tamperedPayload), key);

      const decrypted = service.decryptOAuthState(tamperedState);
      expect(decrypted).toBeNull();
    });

    it('should revoke Google OAuth token and delete storage account record on disconnect', async () => {
      const key = 'test-encryption-key-32-characters-long!';
      const googleProvider = module.get<GoogleDriveStorageProvider>(GoogleDriveStorageProvider);
      const revokeSpy = jest.spyOn(googleProvider, 'revokeToken').mockResolvedValue(undefined);

      const creds = {
        accessToken: 'ya29.to-revoke',
        refreshToken: '1//refresh-to-revoke',
      };
      const encrypted = EncryptionUtil.encrypt(JSON.stringify(creds), key);

      mockPrisma.userStorageAccount.findFirst.mockResolvedValue({
        id: 'acc-1',
        userId: 'user-1',
        provider: 'google_drive',
        credentialsEncrypted: encrypted,
      });
      mockPrisma.userStorageAccount.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.disconnectStorageAccount('user-1', 'google_drive');

      expect(result.status).toBe('success');
      expect(revokeSpy).toHaveBeenCalledWith('1//refresh-to-revoke');
      expect(mockPrisma.userStorageAccount.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', provider: 'google_drive' },
      });
    });

    it('should proactively refresh token if expiry is within 5 minutes and persist to DB', async () => {
      const googleProvider = module.get<GoogleDriveStorageProvider>(GoogleDriveStorageProvider);
      jest.spyOn(googleProvider, 'refreshAccessToken').mockResolvedValue({
        access_token: 'ya29.refreshed-token-proactive',
        expires_in: 3600,
      });

      const creds = {
        accessToken: 'ya29.old-token',
        refreshToken: '1//valid-refresh',
        tokenExpiry: new Date(Date.now() + 2 * 60 * 1000), // expiring in 2 minutes (< 5 min)
        _accountId: 'acc-123',
      };

      const validToken = await googleProvider.getValidAccessToken(creds);

      expect(validToken).toBe('ya29.refreshed-token-proactive');
      expect(creds.accessToken).toBe('ya29.refreshed-token-proactive');
      expect(mockPrisma.userStorageAccount.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'acc-123' },
          data: expect.objectContaining({
            credentialsEncrypted: expect.any(String),
          }),
        }),
      );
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
        skillsToAdd: [{ name: 'Go', category: 'language' as const, years: 3 }],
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
      skills: [{ name: 'TypeScript', years: 4 }],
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
            { name: 'TypeScript', years: 6 },
            { name: 'Go', years: 3 },
          ],
          targetTitles: ['Senior Backend Engineer'],
        } as any);

        const res = await service.applyExtraction('user-1', 'doc-1', {
          selectedSkills: [
            { name: 'TypeScript', years: 6 }, // update existing skill years
            { name: 'Go', years: 3 }, // add new skill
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
              expect.objectContaining({ name: 'TypeScript', years: 6 }),
              expect.objectContaining({ name: 'Go', years: 3 }),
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

    describe('Security isolation', () => {
      it('rejects createJobApplicationWorkspace if job belongs to another ownerUserId', async () => {
        mockPrisma.job.findUnique.mockResolvedValue({
          id: 'job-victim',
          ownerUserId: 'victim-user',
          company: 'Acme',
          title: 'Private Role',
          canonicalUrl: 'https://acme.com/jobs/private',
        });

        await expect(
          service.createJobApplicationWorkspace('attacker-user', 'job-victim'),
        ).rejects.toThrow(ForbiddenException);
      });

      it('rejects createJobApplicationWorkspace cleanly when Google Drive is not connected instead of writing local files', async () => {
        mockPrisma.job.findUnique.mockResolvedValue({
          id: 'job-1',
          ownerUserId: null,
          company: 'Acme',
          title: 'Staff Engineer',
          canonicalUrl: 'https://acme.com/jobs/1',
        });
        mockPrisma.jobScore.findFirst.mockResolvedValue(null);
        mockPrisma.userStorageAccount.findFirst.mockResolvedValue(null);

        await expect(service.createJobApplicationWorkspace('user-1', 'job-1')).rejects.toThrow(
          BadRequestException,
        );
      });

      it('sanitizes HTML, infers metadata, grounds skills, and appends reportMarkdown in Drive dossiers', async () => {
        const key = 'test-encryption-key-32-characters-long!';
        const googleProvider = module.get<GoogleDriveStorageProvider>(GoogleDriveStorageProvider);
        jest.spyOn(googleProvider, 'getValidAccessToken').mockResolvedValue('ya29.valid');
        jest
          .spyOn(googleProvider, 'getOrCreateAppFolder')
          .mockResolvedValueOnce('root-folder')
          .mockResolvedValueOnce('apps-folder')
          .mockResolvedValueOnce('job-folder');

        const uploadedPayloads: Record<string, string> = {};
        jest.spyOn(googleProvider, 'upload').mockImplementation(async (input) => {
          uploadedPayloads[input.name] = input.buffer.toString('utf-8');
          return {
            storageProvider: 'google_drive',
            storageKey: `drive-${input.name}`,
            fileName: input.name,
            mimeType: input.mimeType,
            fileSize: input.buffer.length,
            fileHash: 'hash',
            webViewUrl: `https://drive.google.com/file/d/${input.name}`,
          };
        });

        const encryptedCreds = EncryptionUtil.encrypt(
          JSON.stringify({ accessToken: 'ya29.valid', refreshToken: '1//ref' }),
          key,
        );
        mockPrisma.userStorageAccount.findFirst.mockResolvedValue({
          id: 'acc-drive-1',
          userId: 'user-1',
          provider: 'google_drive',
          credentialsEncrypted: encryptedCreds,
        });
        mockPrisma.userDocument.findMany.mockResolvedValue([]);
        mockPrisma.userDocument.create.mockResolvedValue({ id: 'doc-ws-1' });

        mockPrisma.job.findUnique.mockResolvedValue({
          id: 'job-aisi',
          ownerUserId: null,
          company: 'Aisi',
          title: 'Software Engineer - Science of Evaluation',
          location: 'London',
          workMode: null,
          rawSalary: null,
          employmentType: 'full_time',
          canonicalUrl: 'https://www.arbeitnow.co.uk/jobs/companies/aisi/software-engineer',
          description:
            '&lt;div class=&quot;content-intro&quot;&gt;&lt;p&gt;We use Python, Docker, and Kubernetes. Hybrid working in Central London.&lt;/p&gt;&lt;p&gt;Salary between £65,000 and £145,000 plus pension.&lt;/p&gt;&lt;p&gt; Requires UK BPSS security clearance.&lt;/p&gt;&lt;a href=&quot;https://eur02.safelinks.protection.outlook.com/?url=https%3A%2F%2Faisi.org&amp;data=abc&quot;&gt;https://eur02.safelinks.protection.outlook.com/?url=https%3A%2F%2Faisi.org&amp;data=abc&lt;/a&gt;&lt;p&gt;Find Jobs in United Kingdom on Arbeitnow&lt;/p&gt;&lt;/div&gt;',
        });

        mockPrisma.jobScore.findFirst.mockResolvedValue({
          score: 0.42,
          verdict: 'SKIP',
          explanation: 'Python stack and UK security clearance mismatch.',
          matchedSkills: JSON.stringify(['Docker', 'TypeScript']),
          missingSkills: JSON.stringify(['Docker', 'Python', 'CakePHP', 'PyTorch', 'Laravel']),
          reportMarkdown: '## Detailed Fit\nRequires onsite UK presence and BPSS clearance.',
        });

        const res = await service.createJobApplicationWorkspace('user-1', 'job-aisi');

        expect(res.webViewUrl).toBe('https://drive.google.com/drive/folders/job-folder');

        const overview = uploadedPayloads['job_overview.md'];
        expect(overview).toContain('- **Work Mode:** hybrid');
        expect(overview).toContain('- **Compensation:** £65,000 - £145,000');
        expect(overview).not.toContain('<div');
        expect(overview).not.toContain('safelinks.protection.outlook.com');
        expect(overview).not.toContain('Find Jobs in United Kingdom on Arbeitnow');
        expect(overview).not.toContain('');
        expect(overview).toContain('https://aisi.org');

        const pitch = uploadedPayloads['tailored_pitch.md'];
        expect(pitch).toContain('- **Match Score:** 42%');
        expect(pitch).toContain('- **Verdict:** SKIP');
        expect(pitch).toContain('## Aligned Technical Skills');
        expect(pitch).not.toContain('## Interview Pitch & Key Talking Points');
        expect(pitch).toContain('- Docker');
        expect(pitch).not.toContain('TypeScript');
        expect(pitch).toContain('## Missing Requirements & Gaps');
        const missingSection = pitch.split('## Missing Requirements & Gaps')[1] ?? '';
        expect(missingSection).toContain('- Python');
        expect(missingSection).not.toContain('Docker');
        expect(pitch).not.toContain('CakePHP');
        expect(pitch).not.toContain('PyTorch');
        expect(pitch).not.toContain('Laravel');
        expect(pitch).toContain('## Strategy & Evaluation Report');
        expect(pitch).toContain('Requires onsite UK presence and BPSS clearance.');
      });
    });
  });
});
