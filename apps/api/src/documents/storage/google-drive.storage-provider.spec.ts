import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration';
import type { HttpClientService } from '../../common/http/http-client.service';
import type { PdfParserService } from '../extraction/pdf-parser.service';
import { GoogleDriveStorageProvider } from './google-drive.storage-provider';

describe('GoogleDriveStorageProvider security', () => {
  const postMock = jest.fn();
  const httpClientMock = {
    get: jest.fn(),
    post: postMock,
    delete: jest.fn(),
  } as unknown as HttpClientService;
  const configMock = {
    get: jest.fn(),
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
});
