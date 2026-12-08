import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration';
import type { HttpClientService } from '../../common/http/http-client.service';
import type { PdfParserService } from '../extraction/pdf-parser.service';
import { GoogleDriveStorageProvider } from './google-drive.storage-provider';

describe('GoogleDriveStorageProvider security', () => {
  const getMock = jest.fn();
  const postMock = jest.fn();
  const httpClientMock = {
    get: getMock,
    post: postMock,
    delete: jest.fn(),
  } as unknown as HttpClientService;
  const configMock = {
    get: jest.fn((key: string) => {
      if (key === 'GOOGLE_CLIENT_ID') return 'client-id';
      if (key === 'GOOGLE_CLIENT_SECRET') return 'client-secret';
      return 'encryption-secret-32chars-minimum!!';
    }),
  } as unknown as ConfigService<AppConfig, true>;
  const pdfParserMock = {
    extractText: jest.fn(),
  } as unknown as PdfParserService;

  let provider: GoogleDriveStorageProvider;

  beforeEach(() => {
    jest.clearAllMocks();
    provider = new GoogleDriveStorageProvider(configMock, httpClientMock, pdfParserMock);
  });

  it('rejects CR/LF or non-MIME characters in upload mimeType before constructing multipart headers', async () => {
    await expect(
      provider.upload(
        {
          name: 'resume.md',
          mimeType: 'text/markdown\r\nX-Injected: evil',
          buffer: Buffer.from('# CV'),
        },
        {
          accessToken: 'valid-token',
          tokenExpiry: new Date(Date.now() + 3600_000).toISOString(),
        },
      ),
    ).rejects.toThrow(BadRequestException);
    expect(postMock).not.toHaveBeenCalled();
  });

  it('refreshes access token when tokenExpiry is missing or invalid', async () => {
    postMock.mockResolvedValue({ data: { access_token: 'ya29.fresh', expires_in: 3600 } });

    const token = await provider.getValidAccessToken({
      accessToken: 'ya29.stale',
      refreshToken: '1//refresh',
      tokenExpiry: 'not-a-valid-date',
    });

    expect(token).toBe('ya29.fresh');
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('propagates folder search API errors instead of blindly creating duplicate folders', async () => {
    getMock.mockRejectedValueOnce(new Error('Drive API 500 error'));

    await expect(provider.getOrCreateAppFolder('ya29.token', 'NextOpportunity')).rejects.toThrow(
      /Drive API 500/,
    );
    expect(postMock).not.toHaveBeenCalled();
  });
});
