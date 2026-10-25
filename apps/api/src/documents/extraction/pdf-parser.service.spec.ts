import { Test, TestingModule } from '@nestjs/testing';
import { PdfParserService } from './pdf-parser.service';

describe('PdfParserService', () => {
  let service: PdfParserService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PdfParserService],
    }).compile();

    service = module.get<PdfParserService>(PdfParserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should reject invalid non-PDF buffers', async () => {
    const invalidBuffer = Buffer.from('Not a real PDF content');
    await expect(service.extractText(invalidBuffer)).rejects.toThrow();
  });
});
