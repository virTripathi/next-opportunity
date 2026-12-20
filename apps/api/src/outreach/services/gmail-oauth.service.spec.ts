import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EncryptionUtil } from '../../common/crypto/encryption';
import { GmailOAuthService } from './gmail-oauth.service';

describe('GmailOAuthService', () => {
  const encryptionKey = 'test-encryption-key-min-32-chars-security!';
  const configMock = {
    get: jest.fn((key: string) => {
      const env: Record<string, string> = {
        ENCRYPTION_KEY: encryptionKey,
        GOOGLE_CLIENT_ID: 'client-id-123',
        GOOGLE_CLIENT_SECRET: 'client-secret-456',
        GOOGLE_REDIRECT_URI: 'http://127.0.0.1:3000/documents/google/callback',
      };
      return env[key];
    }),
  } as unknown as ConfigService<any, true>;

  const prismaMock: any = {
    userStorageAccount: {
      findFirst: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
  };

  const httpClientMock: any = {
    post: jest.fn(),
    get: jest.fn(),
  };

  let service: GmailOAuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new GmailOAuthService(configMock, prismaMock, httpClientMock);
  });

  it('builds encrypted OAuth URL with google_gmail purpose and validates redirectUri', () => {
    const url = service.getAuthUrl('user-1', 'http://localhost:5173/outreach');
    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://accounts.google.com');
    expect(parsed.searchParams.get('redirect_uri')).toBe(
      'http://127.0.0.1:3000/documents/google/callback',
    );
    expect(parsed.searchParams.get('state')).toBeTruthy();

    expect(() =>
      service.getAuthUrl('user-1', 'http://localhost:5173', 'https://evil.com/cb'),
    ).toThrow(BadRequestException);
  });

  it('returns cached valid accessToken without calling Google token endpoint', async () => {
    const encrypted = EncryptionUtil.encrypt(
      JSON.stringify({
        accessToken: 'cached-gmail-token',
        refreshToken: 'refresh-tok',
        tokenExpiry: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      }),
      encryptionKey,
    );
    prismaMock.userStorageAccount.findFirst.mockResolvedValue({
      id: 'acc-1',
      credentialsEncrypted: encrypted,
    });

    const token = await service.getValidAccessToken('user-1');
    expect(token).toBe('cached-gmail-token');
    expect(httpClientMock.post).not.toHaveBeenCalled();
  });

  it('throws NotFoundException when disconnecting with no Gmail account', async () => {
    prismaMock.userStorageAccount.findFirst.mockResolvedValue(null);
    await expect(service.disconnect('user-1')).rejects.toThrow(NotFoundException);
  });

  it('revokes upstream token and deletes local Gmail storage account on disconnect', async () => {
    const encrypted = EncryptionUtil.encrypt(
      JSON.stringify({ accessToken: 'acc-tok', refreshToken: 'ref-tok' }),
      encryptionKey,
    );
    prismaMock.userStorageAccount.findFirst.mockResolvedValue({
      id: 'acc-1',
      credentialsEncrypted: encrypted,
    });
    httpClientMock.post.mockResolvedValue({ status: 200 });
    prismaMock.userStorageAccount.deleteMany.mockResolvedValue({ count: 1 });

    const res = await service.disconnect('user-1');
    expect(res).toEqual({ disconnected: true });
    expect(httpClientMock.post).toHaveBeenCalledWith(
      expect.stringContaining('https://oauth2.googleapis.com/revoke?token=ref-tok'),
      null,
      expect.any(Object),
    );
    expect(prismaMock.userStorageAccount.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', provider: 'google_gmail' },
    });
  });

  it('schedules exactly six days after fresh consent and cancels older reminders', async () => {
    const tx = {
      userStorageAccount: {
        updateMany: jest.fn(),
        upsert: jest.fn().mockResolvedValue({ id: 'account' }),
      },
      gmailReminder: { updateMany: jest.fn(), create: jest.fn() },
    };
    const db: any = { $transaction: jest.fn((fn) => fn(tx)) };
    const config: any = {
      get: (k: string) => (k === 'GMAIL_TEST_REMINDERS_ENABLED' ? true : configMock.get(k)),
    };
    const oauth = new GmailOAuthService(config, db, httpClientMock);
    const grant = {
      access_token: 'access',
      refresh_token: 'refresh',
      expires_in: 3600,
      scope: 'https://www.googleapis.com/auth/gmail.readonly',
    };
    httpClientMock.post.mockResolvedValue({ data: grant });
    httpClientMock.get.mockResolvedValue({
      data: { email: 'tester@example.org', verified_email: true },
    });
    await oauth.handleCallback('user', 'code');
    const { authorizedAt, dueAt } = tx.gmailReminder.create.mock.calls[0][0].data;
    expect(dueAt.getTime() - authorizedAt.getTime()).toBe(6 * 86400000);
    expect(
      tx.userStorageAccount.upsert.mock.calls[0][0].update.gmailAuthorizationExpiresAt.getTime() -
        authorizedAt.getTime(),
    ).toBe(7 * 86400000);
    expect(tx.gmailReminder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { state: 'cancelled' } }),
    );
    httpClientMock.post.mockResolvedValue({ data: { ...grant, refresh_token: undefined } });
    await expect(oauth.handleCallback('user', 'code')).rejects.toThrow('offline Gmail');
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it('requires reconnection for expired grants without losing the account identity', async () => {
    prismaMock.userStorageAccount.findFirst.mockResolvedValue({
      accountIdentifier: 'tester@example.org',
      gmailAuthorizationExpiresAt: new Date(Date.now() - 1),
    });
    expect(await service.getConnectionStatus('user')).toEqual({
      connected: false,
      email: 'tester@example.org',
    });
  });
});
