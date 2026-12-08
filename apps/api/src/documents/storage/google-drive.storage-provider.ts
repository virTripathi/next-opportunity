import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import {
  StorageFileDescriptor,
  StorageProvider,
  UploadFileInput,
} from '../contracts/storage-provider.interface';
import { HttpClientService } from '../../common/http/http-client.service';
import { PdfParserService } from '../extraction/pdf-parser.service';
import {
  extractPlainTextFromDocumentBuffer,
  isSafeMimeType,
} from '../extraction/document-format.util';
import { PrismaService } from '../../storage/prisma.service';
import { EncryptionUtil } from '../../common/crypto/encryption';

export interface GoogleDriveCredentials extends Record<string, unknown> {
  accessToken: string;
  refreshToken?: string;
  tokenExpiry?: string | Date;
  appFolderId?: string;
  _accountId?: string;
  _userId?: string;
  accountId?: string;
}

/**
 * GoogleDriveStorageProvider — securely interacts with user's Google Drive cloud account.
 * Operates with the least-privilege scope: "https://www.googleapis.com/auth/drive.file".
 * All external HTTP calls are routed through the resilient, logging, and redacting HttpClientService.
 */
@Injectable()
export class GoogleDriveStorageProvider implements StorageProvider {
  readonly providerName = 'google_drive';
  private readonly logger = new Logger(GoogleDriveStorageProvider.name);
  private readonly httpClient: HttpClientService;

  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    @Optional() httpClient?: HttpClientService,
    @Optional() private pdfParser?: PdfParserService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    this.httpClient = httpClient ?? new HttpClientService();
    if (!this.pdfParser) {
      this.pdfParser = new PdfParserService();
    }
  }

  /**
   * Generates Google OAuth 2.0 consent URL with offline access and drive.file scope.
   */
  getAuthorizationUrl(redirectUri?: string, state?: string): string {
    const clientId = this.configService.get('GOOGLE_CLIENT_ID', { infer: true });
    if (!clientId) {
      throw new BadRequestException(
        'Google Drive OAuth is not configured. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your .env file.',
      );
    }

    const redirect =
      redirectUri || this.configService.get('GOOGLE_REDIRECT_URI', { infer: true }) || '';
    const scopes = [
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/userinfo.email',
    ].join(' ');

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: 'code',
      scope: scopes,
      access_type: 'offline',
      prompt: 'consent',
    });

    if (state) {
      params.set('state', state);
    }

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  /**
   * Exchanges authorization code returned by Google OAuth for tokens and user email.
   */
  async exchangeAuthCode(
    code: string,
    redirectUri?: string,
  ): Promise<{
    accessToken: string;
    refreshToken?: string;
    tokenExpiry: Date;
    email: string;
    appFolderId: string;
  }> {
    const clientId = this.configService.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = this.configService.get('GOOGLE_CLIENT_SECRET', { infer: true });
    const redirect =
      redirectUri ?? this.configService.get('GOOGLE_REDIRECT_URI', { infer: true }) ?? '';

    if (!clientId || !clientSecret) {
      throw new Error(
        'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured in environment variables',
      );
    }

    // 1. Exchange code for access & refresh tokens
    const tokenRes = await this.httpClient.post<{
      access_token: string;
      refresh_token?: string;
      expires_in: number;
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
        serviceName: 'Google-OAuth',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      },
    );

    const tokenData = tokenRes.data;

    // 2. Fetch authenticated user email
    let email = 'connected-user@gmail.com';
    try {
      const userRes = await this.httpClient.get<{ email?: string }>(
        'https://www.googleapis.com/oauth2/v2/userinfo',
        {
          serviceName: 'Google-UserInfo',
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        },
      );
      if (userRes.data?.email) {
        email = userRes.data.email;
      }
    } catch {
      // Ignore userinfo failure; fallback to default alias
    }

    // 3. Create or find dedicated "NextOpportunity" app folder
    const appFolderId = await this.getOrCreateAppFolder(tokenData.access_token);

    return {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      tokenExpiry: new Date(Date.now() + tokenData.expires_in * 1000),
      email,
      appFolderId,
    };
  }

  /**
   * Resolves a valid access token, automatically refreshing if expiring or expired.
   * Proactively refreshes when within 5 minutes of expiration and updates UserStorageAccount in DB.
   */
  async getValidAccessToken(creds?: Record<string, unknown>): Promise<string> {
    const credentials = creds as GoogleDriveCredentials | undefined;
    if (!credentials?.accessToken) {
      throw new Error('Google Drive access token is required for storage operations');
    }

    const expiryTime = credentials.tokenExpiry ? new Date(credentials.tokenExpiry).getTime() : 0;
    const isExpiringSoon = expiryTime > 0 && expiryTime < Date.now() + 5 * 60 * 1000;

    if (isExpiringSoon && credentials.refreshToken) {
      this.logger.log('Access token expiring soon or expired. Refreshing Google OAuth token...');
      const refreshed = await this.refreshAccessToken(credentials.refreshToken);
      credentials.accessToken = refreshed.access_token;
      credentials.tokenExpiry = new Date(Date.now() + refreshed.expires_in * 1000);

      const accountId = (credentials._accountId || credentials.accountId) as string | undefined;
      if (this.prisma && accountId) {
        try {
          const encryptionKey = this.configService.get('ENCRYPTION_KEY', { infer: true });
          const toStore: GoogleDriveCredentials = {
            accessToken: credentials.accessToken,
            refreshToken: credentials.refreshToken,
            tokenExpiry: credentials.tokenExpiry,
            appFolderId: credentials.appFolderId,
          };
          const encrypted = EncryptionUtil.encrypt(JSON.stringify(toStore), encryptionKey);
          await this.prisma.userStorageAccount.update({
            where: { id: accountId },
            data: { credentialsEncrypted: encrypted },
          });
          this.logger.log(`Persisted refreshed Google OAuth token for account ${accountId}`);
        } catch (err) {
          this.logger.error(`Failed to persist refreshed Google credentials: ${err}`);
        }
      }
    }

    return credentials.accessToken;
  }

  /**
   * Revokes an access or refresh token with Google upstream OAuth server.
   */
  async revokeToken(token: string): Promise<void> {
    try {
      await this.httpClient.post(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
        null,
        {
          serviceName: 'Google-TokenRevoke',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        },
      );
      this.logger.log('Successfully revoked Google OAuth token');
    } catch (err) {
      this.logger.warn(`Failed to revoke Google OAuth token with upstream: ${err}`);
    }
  }

  /**
   * Refreshes an expired Google OAuth access token using app client credentials from config.
   */
  async refreshAccessToken(
    refreshToken: string,
  ): Promise<{ access_token: string; expires_in: number }> {
    const clientId = this.configService.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = this.configService.get('GOOGLE_CLIENT_SECRET', { infer: true });

    if (!clientId || !clientSecret) {
      throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required to refresh tokens');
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
        serviceName: 'Google-TokenRefresh',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      },
    );

    return res.data;
  }

  private sanitizeDriveId(storageKey: string): string {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(storageKey)) {
      throw new BadRequestException('Invalid Google Drive file identifier');
    }
    return encodeURIComponent(storageKey);
  }

  private escapeDriveQueryLiteral(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  /**
   * Finds or creates a dedicated "NextOpportunity" application folder on the user's Drive.
   */
  async getOrCreateAppFolder(
    accessToken: string,
    folderName = 'NextOpportunity',
    parentFolderId?: string,
  ): Promise<string> {
    const safeFolderName = this.escapeDriveQueryLiteral(folderName);
    const parentConstraint = parentFolderId
      ? ` and '${this.escapeDriveQueryLiteral(this.sanitizeDriveId(parentFolderId))}' in parents`
      : '';
    const query = encodeURIComponent(
      `mimeType = 'application/vnd.google-apps.folder' and name = '${safeFolderName}' and trashed = false${parentConstraint}`,
    );

    try {
      const searchRes = await this.httpClient.get<{ files?: Array<{ id: string }> }>(
        `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)`,
        {
          serviceName: 'Google-Drive',
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );

      if (searchRes.data?.files && searchRes.data.files.length > 0) {
        return searchRes.data.files[0].id;
      }
    } catch {
      // Fallback to creating folder
    }

    const body: Record<string, unknown> = {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    };
    if (parentFolderId) {
      body.parents = [parentFolderId];
    }

    const createRes = await this.httpClient.post<{ id: string }>(
      'https://www.googleapis.com/drive/v3/files',
      body,
      {
        serviceName: 'Google-Drive',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
      },
    );

    return createRes.data.id;
  }

  async upload(
    file: UploadFileInput,
    credentials?: Record<string, unknown>,
  ): Promise<StorageFileDescriptor> {
    if (!file.mimeType || !isSafeMimeType(file.mimeType)) {
      throw new BadRequestException('Invalid MIME type');
    }
    const token = await this.getValidAccessToken(credentials);
    const parentFolder = (credentials as GoogleDriveCredentials | undefined)?.appFolderId;

    const boundary = `-------NextOpportunityBoundary${Date.now()}`;
    const delimiter = `\r\n--${boundary}\r\n`;
    const closeDelimiter = `\r\n--${boundary}--`;

    const metadata: Record<string, unknown> = {
      name: file.name,
      mimeType: file.mimeType,
      description: 'Uploaded via NextOpportunity',
    };

    if (parentFolder) {
      metadata.parents = [parentFolder];
    }

    const multipartRequestBody = Buffer.concat([
      Buffer.from(
        `${delimiter}Content-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      ),
      Buffer.from(
        `--${boundary}\r\nContent-Type: ${file.mimeType}\r\nContent-Transfer-Encoding: binary\r\n\r\n`,
      ),
      file.buffer,
      Buffer.from(closeDelimiter),
    ]);

    const res = await this.httpClient.post<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      md5Checksum?: string;
      webViewLink?: string;
    }>(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,md5Checksum,webViewLink',
      multipartRequestBody,
      {
        serviceName: 'Google-Drive',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
      },
    );

    const data = res.data;

    return {
      storageProvider: 'google_drive',
      storageKey: data.id,
      storageLocation: parentFolder,
      fileName: data.name,
      mimeType: data.mimeType || file.mimeType,
      fileSize: data.size ? parseInt(data.size, 10) : file.buffer.length,
      fileHash: data.md5Checksum,
      webViewUrl: data.webViewLink ?? `https://drive.google.com/file/d/${data.id}/view`,
    };
  }

  async download(storageKey: string, credentials?: Record<string, unknown>): Promise<Buffer> {
    const safeId = this.sanitizeDriveId(storageKey);
    const token = await this.getValidAccessToken(credentials);
    const res = await this.httpClient.get<Buffer>(
      `https://www.googleapis.com/drive/v3/files/${safeId}?alt=media`,
      {
        serviceName: 'Google-Drive',
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'buffer',
      },
    );

    return Buffer.isBuffer(res.data) ? res.data : Buffer.from(res.data as unknown as ArrayBuffer);
  }

  async extractText(
    storageKey: string,
    mimeType: string,
    credentials?: Record<string, unknown>,
  ): Promise<string> {
    const safeId = this.sanitizeDriveId(storageKey);
    const token = await this.getValidAccessToken(credentials);

    if (mimeType === 'application/vnd.google-apps.document') {
      const exportRes = await this.httpClient.get<string>(
        `https://www.googleapis.com/drive/v3/files/${safeId}/export?mimeType=text/plain`,
        {
          serviceName: 'Google-Drive',
          headers: { Authorization: `Bearer ${token}` },
          responseType: 'text',
        },
      );
      return typeof exportRes.data === 'string' ? exportRes.data : JSON.stringify(exportRes.data);
    }

    if (mimeType.includes('text') || mimeType.includes('markdown')) {
      const buffer = await this.download(storageKey, credentials);
      return buffer.toString('utf8');
    }

    const buffer = await this.download(storageKey, credentials);
    if (mimeType === 'application/pdf' || mimeType.includes('pdf')) {
      if (this.pdfParser) {
        try {
          return await this.pdfParser.extractText(buffer);
        } catch (err) {
          this.logger.warn(`PdfParser failed on Drive file, falling back to regex: ${err}`);
        }
      }
      return this.extractFromPdfBuffer(buffer);
    }

    return extractPlainTextFromDocumentBuffer({
      mimeType,
      buffer,
      pdfParser: this.pdfParser,
    });
  }

  private extractFromPdfBuffer(buffer: Buffer): string {
    const textContent = buffer.toString('binary');
    const textChunks: string[] = [];
    const tjRegex = /\((.*?)\)\s*Tj/g;
    let match: RegExpExecArray | null;

    while ((match = tjRegex.exec(textContent)) !== null) {
      textChunks.push(match[1]);
    }

    if (textChunks.length > 0) {
      return textChunks.join(' ').replace(/\\([()\\])/g, '$1');
    }

    return buffer
      .toString('utf8')
      .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async delete(storageKey: string, credentials?: Record<string, unknown>): Promise<void> {
    const safeId = this.sanitizeDriveId(storageKey);
    const token = await this.getValidAccessToken(credentials);
    try {
      await this.httpClient.delete(`https://www.googleapis.com/drive/v3/files/${safeId}`, {
        serviceName: 'Google-Drive',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (err: unknown) {
      const status = (err as { status?: number }).status;
      if (status !== 404) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Failed to delete Google Drive file "${storageKey}": ${msg}`);
      }
    }
  }

  async getViewerUrl(storageKey: string): Promise<string> {
    const safeId = this.sanitizeDriveId(storageKey);
    return `https://drive.google.com/file/d/${safeId}/view`;
  }
}
