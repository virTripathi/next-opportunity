import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../storage/prisma.service';
import { HttpClientService } from '../../common/http/http-client.service';
import { EncryptionUtil } from '../../common/crypto/encryption';
import { buildEncryptedOAuthState } from '../../common/crypto/oauth-state.util';

export interface GmailOAuthCredentials {
  accessToken: string;
  refreshToken?: string;
  tokenExpiry?: string;
  scope?: string;
  email?: string;
}

const GMAIL_PROVIDER = 'google_gmail';

/**
 * Manages read-only Gmail OAuth2 credentials (`gmail.readonly`) encrypted at rest
 * in UserStorageAccount using the same AES-256-GCM pattern as GoogleDriveStorageProvider.
 */
@Injectable()
export class GmailOAuthService {
  private readonly logger = new Logger(GmailOAuthService.name);
  private readonly httpClient: HttpClientService;

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly prisma: PrismaService,
    @Optional() httpClient?: HttpClientService,
  ) {
    this.httpClient = httpClient ?? new HttpClientService();
  }

  private get encryptionKey(): string {
    return this.configService.get('ENCRYPTION_KEY', { infer: true });
  }

  private resolveValidatedRedirectUri(redirectUri?: string): string {
    const configured = this.configService.get('GOOGLE_REDIRECT_URI', { infer: true }) || '';
    if (redirectUri && redirectUri !== configured) {
      throw new BadRequestException('Untrusted OAuth redirectUri parameter');
    }
    return configured;
  }

  getAuthUrl(userId: string, returnUrl?: string, redirectUri?: string): string {
    const clientId = this.configService.get('GOOGLE_CLIENT_ID', { infer: true });
    if (!clientId) {
      throw new BadRequestException(
        'Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.',
      );
    }

    const redirect = this.resolveValidatedRedirectUri(redirectUri);
    const scopes = [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/userinfo.email',
    ].join(' ');

    const state = buildEncryptedOAuthState(
      { userId, returnUrl, purpose: 'google_gmail' },
      this.encryptionKey,
    );

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: 'code',
      scope: scopes,
      access_type: 'offline',
      prompt: 'consent',
      state,
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async handleCallback(
    userId: string,
    code: string,
    redirectUri?: string,
  ): Promise<{ email: string }> {
    const clientId = this.configService.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = this.configService.get('GOOGLE_CLIENT_SECRET', { infer: true });
    const redirect = this.resolveValidatedRedirectUri(redirectUri);

    if (!clientId || !clientSecret) {
      throw new BadRequestException(
        'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured in .env',
      );
    }

    const tokenRes = await this.httpClient.post<{
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      scope?: string;
    }>(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirect,
        grant_type: 'authorization_code',
      }),
      {
        serviceName: 'Google-Gmail-OAuth',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      },
    );

    let email = 'connected-gmail@gmail.com';
    try {
      const userRes = await this.httpClient.get<{ email?: string }>(
        'https://www.googleapis.com/oauth2/v2/userinfo',
        {
          serviceName: 'Google-UserInfo',
          headers: { Authorization: `Bearer ${tokenRes.data.access_token}` },
        },
      );
      if (userRes.data?.email) {
        email = userRes.data.email;
      }
    } catch {
      // Non-fatal if email alias lookup fails
    }

    const existing = await this.prisma.userStorageAccount.findUnique({
      where: {
        userId_provider_accountIdentifier: {
          userId,
          provider: GMAIL_PROVIDER,
          accountIdentifier: email,
        },
      },
    });

    let preservedRefreshToken: string | undefined;
    if (!tokenRes.data.refresh_token && existing) {
      try {
        const prev = JSON.parse(
          EncryptionUtil.decrypt(existing.credentialsEncrypted, this.encryptionKey),
        ) as GmailOAuthCredentials;
        preservedRefreshToken = prev.refreshToken;
      } catch {
        // Ignore corrupt prior creds
      }
    }

    const credentials: GmailOAuthCredentials = {
      accessToken: tokenRes.data.access_token,
      refreshToken: tokenRes.data.refresh_token ?? preservedRefreshToken,
      tokenExpiry: new Date(Date.now() + tokenRes.data.expires_in * 1000).toISOString(),
      scope: tokenRes.data.scope,
      email,
    };

    const encrypted = EncryptionUtil.encrypt(JSON.stringify(credentials), this.encryptionKey);

    await this.prisma.userStorageAccount.updateMany({
      where: { userId, provider: GMAIL_PROVIDER },
      data: { isDefault: false },
    });

    await this.prisma.userStorageAccount.upsert({
      where: {
        userId_provider_accountIdentifier: {
          userId,
          provider: GMAIL_PROVIDER,
          accountIdentifier: email,
        },
      },
      create: {
        userId,
        provider: GMAIL_PROVIDER,
        accountIdentifier: email,
        isDefault: true,
        credentialsEncrypted: encrypted,
      },
      update: {
        isDefault: true,
        credentialsEncrypted: encrypted,
      },
    });

    return { email };
  }

  async getConnectionStatus(userId: string): Promise<{ connected: boolean; email: string | null }> {
    const account = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider: GMAIL_PROVIDER, isDefault: true },
      select: { accountIdentifier: true },
    });

    return {
      connected: Boolean(account),
      email: account?.accountIdentifier ?? null,
    };
  }

  async getValidAccessToken(userId: string): Promise<string> {
    const account = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider: GMAIL_PROVIDER, isDefault: true },
    });

    if (!account) {
      throw new BadRequestException(
        'Gmail is not connected. Connect your Gmail account in the Outreach Hub first.',
      );
    }

    const creds = JSON.parse(
      EncryptionUtil.decrypt(account.credentialsEncrypted, this.encryptionKey),
    ) as GmailOAuthCredentials;

    const expiryTime = creds.tokenExpiry ? new Date(creds.tokenExpiry).getTime() : 0;
    const isExpiringSoon = !expiryTime || expiryTime < Date.now() + 5 * 60 * 1000;

    if (!isExpiringSoon) {
      return creds.accessToken;
    }

    if (!creds.refreshToken) {
      throw new BadRequestException(
        'Gmail OAuth access token expired and no refresh token is stored. Please reconnect Gmail.',
      );
    }

    const refreshed = await this.refreshAccessToken(creds.refreshToken);
    const updatedCreds: GmailOAuthCredentials = {
      ...creds,
      accessToken: refreshed.access_token,
      tokenExpiry: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    };
    const encrypted = EncryptionUtil.encrypt(JSON.stringify(updatedCreds), this.encryptionKey);

    await this.prisma.userStorageAccount.update({
      where: { id: account.id },
      data: { credentialsEncrypted: encrypted },
    });

    this.logger.log(`Refreshed Gmail OAuth access token for account ${account.id}`);
    return updatedCreds.accessToken;
  }

  async disconnect(userId: string): Promise<{ disconnected: boolean }> {
    const account = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider: GMAIL_PROVIDER },
    });

    if (!account) {
      throw new NotFoundException('No connected Gmail account found');
    }

    try {
      const creds = JSON.parse(
        EncryptionUtil.decrypt(account.credentialsEncrypted, this.encryptionKey),
      ) as GmailOAuthCredentials;
      const token = creds.refreshToken || creds.accessToken;
      if (token) {
        await this.httpClient.post(
          `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
          null,
          {
            serviceName: 'Google-Gmail-Revoke',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          },
        );
      }
    } catch (err) {
      this.logger.warn(`Upstream Gmail token revoke warning: ${err}`);
    }

    await this.prisma.userStorageAccount.deleteMany({
      where: { userId, provider: GMAIL_PROVIDER },
    });

    if (typeof this.prisma.gmailSyncState?.updateMany === 'function') {
      await this.prisma.gmailSyncState.updateMany({
        where: { userId },
        data: {
          lastMorningError: null,
          lastEveningError: null,
          lastMorningStatus: 'idle',
          lastEveningStatus: 'idle',
        },
      });
    }

    return { disconnected: true };
  }

  private async refreshAccessToken(
    refreshToken: string,
  ): Promise<{ access_token: string; expires_in: number }> {
    const clientId = this.configService.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = this.configService.get('GOOGLE_CLIENT_SECRET', { infer: true });

    if (!clientId || !clientSecret) {
      throw new BadRequestException(
        'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured in .env',
      );
    }

    const res = await this.httpClient.post<{ access_token: string; expires_in: number }>(
      'https://oauth2.googleapis.com/token',
      new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
      {
        serviceName: 'Google-Gmail-Refresh',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      },
    );

    return res.data;
  }
}
