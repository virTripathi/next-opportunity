import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../storage/prisma.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { GoogleDriveStorageProvider } from './storage/google-drive.storage-provider';
import { EncryptionUtil } from '../common/crypto/encryption';
import { AppConfig } from '../config/configuration';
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

  private async ensureUserProfile(userId: string, email?: string) {
    const existing = await this.prisma.userProfile.findUnique({ where: { id: userId } });
    if (!existing) {
      await this.prisma.userProfile.create({
        data: {
          id: userId,
          name: 'Candidate',
          headline: 'Software Engineer',
          email: email || null,
          targetWorkTypes: JSON.stringify(['full_time', 'b2b']),
          targetWorkModes: JSON.stringify(['remote']),
          targetSeniority: JSON.stringify(['senior']),
        },
      });
    } else if (email && !existing.email) {
      await this.prisma.userProfile.update({
        where: { id: userId },
        data: { email },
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
    const defaultProvider =
      this.configService.get('DEFAULT_STORAGE_PROVIDER', { infer: true }) ?? 'google_drive';
    const providerName = input.storageProvider ?? defaultProvider;

    const provider = this.storageRegistry.get(providerName);
    const creds = await this.getDecryptedCredentials(userId, providerName);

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
    return this.prisma.userDocument.create({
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

    return this.prisma.userDocument.create({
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
  }

  /**
   * Re-syncs latest text from Google Drive or Local storage for an existing document.
   */
  async syncDocument(id: string) {
    const doc = await this.getDocumentById(id);
    const provider = this.storageRegistry.get(doc.storageProvider);
    const creds = await this.getDecryptedCredentials(doc.userId, doc.storageProvider);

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

  async getGoogleAuthUrl(redirectUri?: string): Promise<string> {
    const googleProvider = this.storageRegistry.get('google_drive') as GoogleDriveStorageProvider;
    return googleProvider.getAuthorizationUrl(redirectUri);
  }

  async handleGoogleOAuthCallback(userId: string, code: string, redirectUri?: string) {
    const googleProvider = this.storageRegistry.get('google_drive') as GoogleDriveStorageProvider;
    const authResult = await googleProvider.exchangeAuthCode(code, redirectUri);

    await this.ensureUserProfile(userId, authResult.email);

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
    await this.ensureUserProfile(
      userId,
      input.provider === 'google_drive' ? input.accountIdentifier : undefined,
    );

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
      return JSON.parse(decrypted) as Record<string, unknown>;
    } catch (err) {
      this.logger.error(`Failed to decrypt credentials for provider ${provider}: ${err}`);
      return undefined;
    }
  }
}
