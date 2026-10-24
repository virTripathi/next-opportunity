import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DocumentsService } from './documents.service';
import { PrismaService } from '../storage/prisma.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { GoogleDriveStorageProvider } from './storage/google-drive.storage-provider';
import { LocalStorageProvider } from './storage/local.storage-provider';

describe('DocumentsService', () => {
  let service: DocumentsService;
  let localProvider: LocalStorageProvider;
  let module: TestingModule;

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

    module = await Test.createTestingModule({
      providers: [
        DocumentsService,
        StorageProviderRegistry,
        GoogleDriveStorageProvider,
        LocalStorageProvider,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: ConfigService, useValue: mockConfig },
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
});
