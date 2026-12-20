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
import { HttpClientError, HttpClientService } from '../../common/http/http-client.service';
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
      refresh_token_expires_in?: number;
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

    const grant = tokenRes.data;
    if (
      !grant.refresh_token ||
      !grant.scope?.split(' ').includes('https://www.googleapis.com/auth/gmail.readonly')
    ) {
      throw new BadRequestException(
        'Google did not grant offline Gmail read access. Reconnect Gmail and approve access.',
      );
    }
    const authorizedAt = new Date();
    const testing = this.configService.get('GMAIL_TEST_REMINDERS_ENABLED', { infer: true });
    const lifetime = grant.refresh_token_expires_in ?? (testing ? 7 * 86400 : undefined);
    const expiresAt = lifetime ? new Date(authorizedAt.getTime() + lifetime * 1000) : null;
    const userRes = await this.httpClient.get<{ email?: string; verified_email?: boolean }>(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      {
        serviceName: 'Google-UserInfo',
        headers: { Authorization: `Bearer ${grant.access_token}` },
      },
    );
    const email = userRes.data.email;
    if (!email || userRes.data.verified_email !== true) {
      throw new BadRequestException('Google did not return a verified Gmail address.');
    }

    const credentials: GmailOAuthCredentials = {
      accessToken: tokenRes.data.access_token,
      refreshToken: grant.refresh_token,
      tokenExpiry: new Date(Date.now() + tokenRes.data.expires_in * 1000).toISOString(),
      scope: tokenRes.data.scope,
      email,
    };

    const encrypted = EncryptionUtil.encrypt(JSON.stringify(credentials), this.encryptionKey);

    await this.prisma.$transaction(
      async (tx) => {
        const where = { userId, provider: GMAIL_PROVIDER };
        await tx.userStorageAccount.updateMany({ where, data: { isDefault: false } });
        await tx.gmailReminder.updateMany({
          where: { account: where, state: 'pending' },
          data: { state: 'cancelled' },
        });
        const identity = { ...where, accountIdentifier: email };
        const data = {
          isDefault: true,
          credentialsEncrypted: encrypted,
          gmailAuthorizedAt: authorizedAt,
          gmailAuthorizationExpiresAt: expiresAt,
          gmailReconnectRequired: false,
        };
        const account = await tx.userStorageAccount.upsert({
          where: { userId_provider_accountIdentifier: identity },
          create: { ...identity, ...data },
          update: data,
        });
        if (testing && expiresAt) {
          await tx.gmailReminder.create({
            data: {
              accountId: account.id,
              authorizedAt,
              dueAt: new Date(expiresAt.getTime() - 86400000),
            },
          });
        }
      },
      { isolationLevel: 'Serializable' },
    );

    return { email };
  }

  async getConnectionStatus(userId: string): Promise<{ connected: boolean; email: string | null }> {
    const account = await this.prisma.userStorageAccount.findFirst({
      where: { userId, provider: GMAIL_PROVIDER, isDefault: true },
      select: {
        accountIdentifier: true,
        gmailReconnectRequired: true,
        gmailAuthorizationExpiresAt: true,
      },
    });

    return {
      connected: Boolean(
        account &&
        !account.gmailReconnectRequired &&
        (!account.gmailAuthorizationExpiresAt ||
          account.gmailAuthorizationExpiresAt.getTime() > Date.now()),
      ),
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

    if (
      account.gmailReconnectRequired ||
      (account.gmailAuthorizationExpiresAt &&
        account.gmailAuthorizationExpiresAt.getTime() <= Date.now())
    ) {
      throw new BadRequestException('Gmail authorization expired. Reconnect Gmail in Outreach.');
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

    const current = {
      id: account.id,
      gmailAuthorizedAt: account.gmailAuthorizedAt,
      isDefault: true,
    };
    const refreshed = await this.refreshAccessToken(creds.refreshToken).catch(
      async (error: unknown) => {
        if (
          error instanceof HttpClientError &&
          error.status === 400 &&
          /invalid_grant/.test(error.responseBody ?? error.message)
        ) {
          await this.prisma.userStorageAccount.updateMany({
            where: current,
            data: { gmailReconnectRequired: true },
          });
        }
        throw error;
      },
    );
    const updatedCreds: GmailOAuthCredentials = {
      ...creds,
      accessToken: refreshed.access_token,
      tokenExpiry: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    };
    const encrypted = EncryptionUtil.encrypt(JSON.stringify(updatedCreds), this.encryptionKey);

    const refreshedAccount = await this.prisma.userStorageAccount.updateMany({
      where: current,
      data: { credentialsEncrypted: encrypted },
    });

    if (!refreshedAccount.count)
      throw new BadRequestException('Gmail connection changed during refresh.');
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
