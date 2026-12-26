import { Test, TestingModule } from '@nestjs/testing';
import { PDFParse } from 'pdf-parse';
import { PdfParserService } from './pdf-parser.service';

jest.mock('pdf-parse', () => ({
  PDFParse: jest.fn(),
}));

describe('PdfParserService', () => {
  let service: PdfParserService;
  const mockPdfParse = PDFParse as unknown as jest.Mock;

  beforeEach(async () => {
    mockPdfParse.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      providers: [PdfParserService],
    }).compile();

    service = module.get<PdfParserService>(PdfParserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should reject invalid non-PDF buffers', async () => {
    const destroy = jest.fn().mockResolvedValue(undefined);
    mockPdfParse.mockImplementationOnce(() => ({
      getText: jest.fn().mockRejectedValue(new Error('Invalid PDF structure')),
      getInfo: jest.fn(),
      destroy,
    }));

    const invalidBuffer = Buffer.from('Not a real PDF content');
    await expect(service.extractText(invalidBuffer)).rejects.toThrow('Invalid PDF structure');
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('appends deduplicated embedded https hyperlink URLs not already present in plain text', async () => {
    const destroy = jest.fn().mockResolvedValue(undefined);
    mockPdfParse.mockImplementationOnce(() => ({
      getText: jest.fn().mockResolvedValue({
        text: 'Virat Tripathi\nhttps://existing.example.com',
        total: 2,
      }),
      getInfo: jest.fn().mockResolvedValue({
        pages: [
          {
            links: [
              { text: 'Email', url: 'mailto:virat@example.com' },
              { text: 'Existing', url: 'https://existing.example.com/' },
              { text: 'GitHub', url: 'https://github.com/virTripathi' },
              { text: 'GitHub Dup', url: 'https://github.com/virTripathi/' },
            ],
          },
          {
            links: [{ text: 'LinkedIn', url: 'https://linkedin.com/in/virat-test' }],
          },
        ],
      }),
      destroy,
    }));

    const extracted = await service.extractText(Buffer.from('%PDF-1.4'));
    expect(extracted).toContain('Virat Tripathi');
    expect(extracted).toContain('--- EMBEDDED LINKS ---');
    expect(extracted).toContain('GitHub: https://github.com/virTripathi');
    expect(extracted).toContain('LinkedIn: https://linkedin.com/in/virat-test');
    expect(extracted).not.toContain('mailto:virat@example.com');
    expect(extracted).not.toContain('GitHub Dup');
    expect(extracted).not.toContain('Existing:');
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
