import { Injectable, Logger } from '@nestjs/common';
import { PDFParse } from 'pdf-parse';

@Injectable()
export class PdfParserService {
  private readonly logger = new Logger(PdfParserService.name);

  /**
   * Extracts clean, layout-aware plain text from a raw PDF buffer.
   */
  async extractText(buffer: Buffer): Promise<string> {
    try {
      const parser = new PDFParse({ data: buffer });
      const result = await parser.getText();
      const text = result?.text?.trim() ?? '';
      this.logger.debug(`Extracted ${text.length} characters across ${result?.total ?? 1} page(s)`);
      return text;
    } catch (err) {
      this.logger.error(
        `Failed to parse PDF document buffer: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    }
  }
}
