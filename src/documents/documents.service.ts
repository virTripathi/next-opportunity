import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../storage/prisma.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { EncryptionUtil } from '../common/crypto/encryption';
import { AppConfig } from '../config/configuration';
import {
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

  /**
   * Uploads a document via the active storage provider (Google Drive, S3, or Local)
   * and saves the document record with pre-extracted text.
   */
  async uploadDocument(
    userId: string,
    input: UploadDocumentDto,
    file: { name: string; buffer: Buffer; mimeType: string },
  ) {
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
   * Links an existing document from the user's Google Drive (e.g. chosen via Google Drive Picker).
   */
  async linkDriveDocument(userId: string, input: LinkDriveDocumentDto) {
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
   * Re-syncs latest text from Google Drive or S3 for an existing document.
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
  // Storage Accounts & Credentials
  // ---------------------------------------------------------------------------

  async saveStorageAccount(userId: string, input: SaveStorageAccountDto) {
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
