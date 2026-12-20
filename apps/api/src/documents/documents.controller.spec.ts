import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DocumentsController, UploadedFileObject } from './documents.controller';
import { DocumentsService } from './documents.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';

describe('DocumentsController', () => {
  let controller: DocumentsController;
  let mockDocumentsService: jest.Mocked<DocumentsService>;
  let mockStorageRegistry: jest.Mocked<StorageProviderRegistry>;

  const mockExtractionResult = {
    documentId: 'doc-1',
    documentTitle: 'Resume.pdf',
    extractedAt: '2026-10-25T00:00:00.000Z',
    modelUsed: 'gemini-2.0-flash',
    skills: [{ name: 'TypeScript', years: 5 }],
    targetTitles: ['Senior Backend Engineer'],
    inferredSeniority: ['senior' as const],
    inferredWorkModes: ['remote' as const],
    experiences: [],
    diff: {
      skillsToAdd: [{ name: 'TypeScript', years: 5 }],
      skillsExisting: [],
      titlesToAdd: ['Senior Backend Engineer'],
      titlesExisting: [],
      suggestedSeniority: ['senior' as const],
      suggestedWorkModes: ['remote' as const],
    },
  };

  beforeEach(async () => {
    mockDocumentsService = {
      extractDocument: jest.fn().mockResolvedValue(mockExtractionResult),
      parsePreview: jest.fn().mockResolvedValue(mockExtractionResult),
      applyExtraction: jest.fn().mockResolvedValue({
        status: 'success',
        message: 'Extraction successfully applied',
        skillsAddedCount: 1,
        skillsUpdatedCount: 0,
        preferencesSynchronized: true,
        profile: { id: 'user-1' },
      }),
      listDocuments: jest.fn(),
      getDocumentById: jest.fn(),
      uploadDocument: jest.fn(),
      createDocument: jest.fn(),
      linkDriveDocument: jest.fn(),
      syncDocument: jest.fn(),
      setPrimaryDocument: jest.fn(),
      deleteDocument: jest.fn(),
      saveStorageAccount: jest.fn(),
      listStorageAccounts: jest.fn(),
      disconnectStorageAccount: jest.fn(),
      decryptOAuthState: jest.fn(),
      handleGoogleOAuthCallback: jest.fn(),
    } as unknown as jest.Mocked<DocumentsService>;

    mockStorageRegistry = {
      getRegisteredProviders: jest.fn().mockReturnValue(['google_drive', 'local']),
      get: jest.fn(),
    } as unknown as jest.Mocked<StorageProviderRegistry>;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DocumentsController],
      providers: [
        { provide: DocumentsService, useValue: mockDocumentsService },
        { provide: StorageProviderRegistry, useValue: mockStorageRegistry },
      ],
    }).compile();

    controller = module.get<DocumentsController>(DocumentsController);
  });

  describe('parsePreview', () => {
    it('should parse preview from uploaded multipart file', async () => {
      const file: UploadedFileObject = {
        fieldname: 'file',
        originalname: 'test-resume.md',
        encoding: '7bit',
        mimetype: 'text/markdown',
        size: 100,
        buffer: Buffer.from('# Resume\n\nTypeScript and Go developer'),
      };

      const result = await controller.parsePreview('user-1', file);

      expect(mockDocumentsService.parsePreview).toHaveBeenCalledWith(
        'user-1',
        '# Resume\n\nTypeScript and Go developer',
        'test-resume.md',
      );
      expect(result).toEqual(mockExtractionResult);
    });

    it('should parse preview from JSON payload with text', async () => {
      const result = await controller.parsePreview('user-1', undefined, {
        text: 'Plain text resume',
        title: 'custom-title.txt',
      });

      expect(mockDocumentsService.parsePreview).toHaveBeenCalledWith(
        'user-1',
        'Plain text resume',
        'custom-title.txt',
      );
      expect(result).toEqual(mockExtractionResult);
    });

    it('should throw BadRequestException if neither file nor text is provided', async () => {
      await expect(controller.parsePreview('user-1', undefined, {})).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should reject oversized or invalid JSON text payload in parsePreview', async () => {
      await expect(
        controller.parsePreview('user-1', undefined, {
          text: 'x'.repeat(200_001),
        }),
      ).rejects.toThrow();

      await expect(
        controller.parsePreview('user-1', undefined, {
          text: 12345 as any,
        }),
      ).rejects.toThrow();
    });

    it('should reject .docx uploads in parsePreview with BadRequestException', async () => {
      const file: UploadedFileObject = {
        fieldname: 'file',
        originalname: 'resume.docx',
        encoding: '7bit',
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size: 6,
        buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
      };

      await expect(controller.parsePreview('user-1', file)).rejects.toThrow(BadRequestException);
      expect(mockDocumentsService.parsePreview).not.toHaveBeenCalled();
    });
  });

  describe('extractDocument', () => {
    it('should delegate to documentsService.extractDocument with autoApply=false by default', async () => {
      const result = await controller.extractDocument('doc-1', 'user-1', undefined);

      expect(mockDocumentsService.extractDocument).toHaveBeenCalledWith('user-1', 'doc-1', false);
      expect(result).toEqual(mockExtractionResult);
    });

    it('should pass autoApply=true when query parameter is "true"', async () => {
      await controller.extractDocument('doc-1', 'user-1', 'true');

      expect(mockDocumentsService.extractDocument).toHaveBeenCalledWith('user-1', 'doc-1', true);
    });

    it('should pass syncAutofill=true when syncAutofill query parameter is "true"', async () => {
      await controller.extractDocument('doc-1', 'user-1', undefined, 'true');

      expect(mockDocumentsService.extractDocument).toHaveBeenCalledWith(
        'user-1',
        'doc-1',
        false,
        true,
      );
    });
  });

  describe('applyExtraction', () => {
    it('should validate body and delegate to documentsService.applyExtraction', async () => {
      const body = {
        selectedSkills: [{ name: 'TypeScript', years: 5 }],
        selectedTitles: ['Senior Backend Engineer'],
        selectedSeniority: ['senior' as const],
        selectedWorkModes: ['remote' as const],
        syncSearchPreferences: true,
      };

      const result = await controller.applyExtraction('doc-1', body, 'user-1');

      expect(mockDocumentsService.applyExtraction).toHaveBeenCalledWith(
        'user-1',
        'doc-1',
        expect.objectContaining({
          ...body,
          importExperiences: false,
          updateHeadlineAndBio: false,
        }),
      );
      expect(result.status).toBe('success');
    });
  });

  describe('disconnectStorageAccount', () => {
    it('should delegate to documentsService.disconnectStorageAccount', async () => {
      mockDocumentsService.disconnectStorageAccount.mockResolvedValue({
        status: 'success',
        message: 'Storage account "google_drive" successfully disconnected and revoked.',
      });

      const res = await controller.disconnectStorageAccount('google_drive', 'user-1');

      expect(mockDocumentsService.disconnectStorageAccount).toHaveBeenCalledWith(
        'user-1',
        'google_drive',
      );
      expect(res.status).toBe('success');
    });
  });

  describe('handleGoogleCallback', () => {
    it('should throw BadRequestException if state is invalid or expired', async () => {
      mockDocumentsService.decryptOAuthState.mockReturnValue(null);

      const mockReq = { headers: {} } as any;
      const mockRes = { redirect: jest.fn() } as any;

      await expect(
        controller.handleGoogleCallback(
          'auth-code',
          undefined,
          'invalid-expired-state',
          undefined,
          mockReq,
          mockRes,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException if state is omitted (CSRF protection)', async () => {
      const mockReq = { headers: {} } as any;
      const mockRes = { redirect: jest.fn() } as any;

      await expect(
        controller.handleGoogleCallback(
          'auth-code',
          'user-1',
          undefined,
          undefined,
          mockReq,
          mockRes,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should reject backslash open redirect returnUrl like /\\\\evil.com', async () => {
      mockDocumentsService.decryptOAuthState.mockReturnValue({
        userId: 'user-1',
        returnUrl: '/\\evil.com',
        purpose: 'google_drive',
      });
      mockDocumentsService.handleGoogleOAuthCallback.mockResolvedValue({} as any);

      const mockReq = { headers: {} } as any;
      const mockRes = { redirect: jest.fn() } as any;

      await controller.handleGoogleCallback(
        'auth-code',
        undefined,
        'valid-state',
        undefined,
        mockReq,
        mockRes,
      );

      expect(mockRes.redirect).toHaveBeenCalledWith(
        expect.stringContaining('http://localhost:5173'),
      );
      expect(mockRes.redirect).not.toHaveBeenCalledWith(expect.stringContaining('evil.com'));
    });

    it('resolves relative returnUrl paths against frontend origin and preserves drive_connected/gmail_connected query params', async () => {
      mockDocumentsService.decryptOAuthState.mockReturnValue({
        userId: 'user-1',
        returnUrl: '/profile?tab=connections',
        purpose: 'google_drive',
      });
      mockDocumentsService.handleGoogleOAuthCallback.mockResolvedValue({} as any);

      const mockReq = { headers: {} } as any;
      const mockRes = { redirect: jest.fn() } as any;

      await controller.handleGoogleCallback(
        'auth-code',
        undefined,
        'valid-state',
        undefined,
        mockReq,
        mockRes,
      );

      expect(mockRes.redirect).toHaveBeenCalledWith(
        'http://localhost:5173/profile?tab=connections&drive_connected=true',
      );
    });

    it('should reject untrusted redirectUri in getGoogleAuthUrl', async () => {
      await expect(
        controller.getGoogleAuthUrl('user-1', 'http://localhost:5174', 'https://attacker.com/cb'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('HTTP route precedence', () => {
    it('routes GET /documents/storage-accounts to listStorageAccounts instead of :id', async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [DocumentsController],
        providers: [
          { provide: DocumentsService, useValue: mockDocumentsService },
          { provide: StorageProviderRegistry, useValue: mockStorageRegistry },
        ],
      }).compile();

      const app: INestApplication = moduleRef.createNestApplication();
      app.use((req: any, _res: any, next: () => void) => {
        req.user = { id: 'user-1', email: 'u@example.com', role: 'user' };
        next();
      });
      await app.init();

      mockDocumentsService.listStorageAccounts.mockResolvedValue([{ id: 'acc-1' }] as any);
      const res = await request(app.getHttpServer()).get('/documents/storage-accounts');

      expect(res.status).toBe(200);
      expect(mockDocumentsService.listStorageAccounts).toHaveBeenCalledWith('user-1');
      expect(mockDocumentsService.getDocumentById).not.toHaveBeenCalled();

      await app.close();
    });
  });
});
