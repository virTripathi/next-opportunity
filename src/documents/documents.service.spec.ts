import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DocumentsService } from './documents.service';
import { PrismaService } from '../storage/prisma.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { GoogleDriveStorageProvider } from './storage/google-drive.storage-provider';
import { S3StorageProvider } from './storage/s3.storage-provider';
import { LocalStorageProvider } from './storage/local.storage-provider';

describe('DocumentsService', () => {
  let service: DocumentsService;
  let localProvider: LocalStorageProvider;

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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DocumentsService,
        StorageProviderRegistry,
        GoogleDriveStorageProvider,
        S3StorageProvider,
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
  });
});
