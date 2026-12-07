import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { EncryptionUtil } from '../common/crypto/encryption';
import {
  buildEncryptedOAuthState,
  GoogleOAuthPurpose,
  OAUTH_NONCE_STORE,
  OAuthNonceStore,
  parseEncryptedOAuthState,
} from '../common/crypto/oauth-state.util';
import { PrismaService } from '../storage/prisma.service';
import { SaveStorageAccountDto } from './dto/documents.dto';
import {
  GoogleDriveCredentials,
  GoogleDriveStorageProvider,
} from './storage/google-drive.storage-provider';
import { StorageProviderRegistry } from './storage/storage-provider.registry';

/**
 * Manages OAuth state signing, Google Drive token exchange, and encrypted UserStorageAccount records.
 */
@Injectable()
export class DriveAccountService {
  private readonly logger = new Logger(DriveAccountService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storageRegistry: StorageProviderRegistry,
    private readonly configService: ConfigService<AppConfig, true>,
    @Optional() @Inject(OAUTH_NONCE_STORE) private readonly nonceStore?: OAuthNonceStore,
  ) {}

  private get encryptionKey(): string {
    return this.configService.get('ENCRYPTION_KEY', { infer: true });
  }

  async ensureUserProfile(userId: string): Promise<void> {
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

  assertProviderConnected(providerName: string, creds?: Record<string, unknown>): void {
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
}
