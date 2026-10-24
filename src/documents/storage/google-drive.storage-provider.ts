import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import {
  StorageFileDescriptor,
  StorageProvider,
  UploadFileInput,
} from '../contracts/storage-provider.interface';

export interface GoogleDriveCredentials {
  accessToken: string;
  refreshToken?: string;
  tokenExpiry?: string | Date;
  appFolderId?: string;
}

/**
 * GoogleDriveStorageProvider — securely interacts with user's Google Drive cloud account.
 * Operates with the least-privilege scope: "https://www.googleapis.com/auth/drive.file".
 */
@Injectable()
export class GoogleDriveStorageProvider implements StorageProvider {
  readonly providerName = 'google_drive';
  private readonly logger = new Logger(GoogleDriveStorageProvider.name);

  constructor(private readonly configService: ConfigService<AppConfig, true>) {}

  /**
   * Generates Google OAuth 2.0 consent URL with offline access and drive.file scope.
   */
  getAuthorizationUrl(redirectUri?: string): string {
    const clientId = this.configService.get('GOOGLE_CLIENT_ID', { infer: true });
    if (!clientId) {
      throw new BadRequestException(
        'Google Drive OAuth is not configured. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your .env file.',
      );
    }

    const redirect =
      redirectUri ?? this.configService.get('GOOGLE_REDIRECT_URI', { infer: true }) ?? '';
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
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirect,
        grant_type: 'authorization_code',
      }).toString(),
    });

    if (!tokenRes.ok) {
      const err = await tokenRes.text();
      throw new Error(`Google OAuth code exchange failed (${tokenRes.status}): ${err}`);
    }

    const tokenData = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };

    // 2. Fetch authenticated user email
    const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const userData = userRes.ok
      ? ((await userRes.json()) as { email?: string })
      : { email: undefined };

    const email = userData.email || 'connected-user@gmail.com';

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
   * Resolves a valid access token, automatically refreshing if expired.
   */
  private async getValidAccessToken(creds?: Record<string, unknown>): Promise<string> {
    const credentials = creds as GoogleDriveCredentials | undefined;
    if (!credentials?.accessToken) {
      throw new Error('Google Drive access token is required for storage operations');
    }

    const isExpired =
      credentials.tokenExpiry && new Date(credentials.tokenExpiry).getTime() < Date.now() + 60000;

    if (isExpired && credentials.refreshToken) {
      this.logger.log('Access token expired. Refreshing Google OAuth token...');
      const refreshed = await this.refreshAccessToken(credentials.refreshToken);
      credentials.accessToken = refreshed.access_token;
      credentials.tokenExpiry = new Date(Date.now() + refreshed.expires_in * 1000);
    }

    return credentials.accessToken;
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

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }).toString(),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Failed to refresh Google Drive token: ${err}`);
    }

    return (await res.json()) as { access_token: string; expires_in: number };
  }

  /**
   * Finds or creates a dedicated "NextOpportunity" application folder on the user's Drive.
   */
  async getOrCreateAppFolder(accessToken: string, folderName = 'NextOpportunity'): Promise<string> {
    const query = encodeURIComponent(
      `mimeType = 'application/vnd.google-apps.folder' and name = '${folderName}' and trashed = false`,
    );
    const searchRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (searchRes.ok) {
      const data = (await searchRes.json()) as { files?: Array<{ id: string }> };
      if (data.files && data.files.length > 0) {
        return data.files[0].id;
      }
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });

    if (!createRes.ok) {
      const err = await createRes.text();
      throw new Error(`Failed to create app folder in Google Drive: ${err}`);
    }

    const created = (await createRes.json()) as { id: string };
    return created.id;
  }

  async upload(
    file: UploadFileInput,
    credentials?: Record<string, unknown>,
  ): Promise<StorageFileDescriptor> {
    const token = await this.getValidAccessToken(credentials);
    const driveCreds = credentials as GoogleDriveCredentials | undefined;
    const parentFolder = file.folderOrBucket ?? driveCreds?.appFolderId;

    const metadata: Record<string, unknown> = {
      name: file.name,
    };
    if (parentFolder) {
      metadata.parents = [parentFolder];
    }

    const boundary = '-------NextOpportunityBoundary' + Date.now();
    const delimiter = `\r\n--${boundary}\r\n`;
    const closeDelimiter = `\r\n--${boundary}--`;

    const multipartRequestBody = Buffer.concat([
      Buffer.from(
        delimiter +
          'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
          JSON.stringify(metadata) +
          delimiter +
          `Content-Type: ${file.mimeType}\r\n\r\n`,
      ),
      file.buffer,
      Buffer.from(closeDelimiter),
    ]);

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,md5Checksum,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartRequestBody,
      },
    );

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Google Drive upload failed (${res.status}): ${err}`);
    }

    const data = (await res.json()) as {
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      md5Checksum?: string;
      webViewLink?: string;
    };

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
    const token = await this.getValidAccessToken(credentials);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${storageKey}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Google Drive download failed for file "${storageKey}": ${err}`);
    }

    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async extractText(
    storageKey: string,
    mimeType: string,
    credentials?: Record<string, unknown>,
  ): Promise<string> {
    const token = await this.getValidAccessToken(credentials);

    if (mimeType === 'application/vnd.google-apps.document') {
      const exportRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${storageKey}/export?mimeType=text/plain`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (!exportRes.ok) {
        throw new Error(`Failed to export Google Doc text: ${await exportRes.text()}`);
      }
      return exportRes.text();
    }

    if (mimeType.includes('text') || mimeType.includes('markdown')) {
      const buffer = await this.download(storageKey, credentials);
      return buffer.toString('utf8');
    }

    const buffer = await this.download(storageKey, credentials);
    return this.extractFromPdfBuffer(buffer);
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
    const token = await this.getValidAccessToken(credentials);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${storageKey}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok && res.status !== 404) {
      const err = await res.text();
      throw new Error(`Failed to delete Google Drive file "${storageKey}": ${err}`);
    }
  }

  async getViewerUrl(storageKey: string): Promise<string> {
    return `https://drive.google.com/file/d/${storageKey}/view`;
  }
}
