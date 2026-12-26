import { Injectable, Logger } from '@nestjs/common';
import { PDFParse } from 'pdf-parse';

interface PdfPageLink {
  url?: string;
  text?: string;
}

@Injectable()
export class PdfParserService {
  private readonly logger = new Logger(PdfParserService.name);

  /**
   * Extracts clean, layout-aware plain text plus embedded hyperlink URLs from a raw PDF buffer.
   */
  async extractText(buffer: Buffer): Promise<string> {
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      const text = result?.text?.trim() ?? '';
      const embeddedLinks = await this.extractEmbeddedLinks(parser, text);
      const combined =
        embeddedLinks.length > 0
          ? `${text}\n\n--- EMBEDDED LINKS ---\n${embeddedLinks.join('\n')}`
          : text;
      this.logger.debug(
        `Extracted ${combined.length} characters (${embeddedLinks.length} embedded link(s)) across ${result?.total ?? 1} page(s)`,
      );
      return combined;
    } catch (err) {
      this.logger.error(
        `Failed to parse PDF document buffer: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    } finally {
      if (typeof parser.destroy === 'function') {
        await parser.destroy().catch(() => undefined);
      }
    }
  }

  private async extractEmbeddedLinks(parser: PDFParse, existingText: string): Promise<string[]> {
    try {
      const info = await parser.getInfo({ parsePageInfo: true });
      const pages = Array.isArray(info?.pages) ? info.pages : [];
      const seenUrls = new Set<string>();
      const lowerText = existingText.toLowerCase();
      const output: string[] = [];

      for (const page of pages) {
        const links: PdfPageLink[] = Array.isArray(page?.links) ? page.links : [];
        for (const link of links) {
          const url = typeof link?.url === 'string' ? link.url.trim() : '';
          if (!/^https?:\/\//i.test(url)) continue;
          const normalizedKey = url.toLowerCase().replace(/\/+$/, '');
          if (seenUrls.has(normalizedKey) || lowerText.includes(normalizedKey)) continue;
          seenUrls.add(normalizedKey);
          const label = typeof link?.text === 'string' ? link.text.trim() : '';
          output.push(label ? `${label}: ${url}` : url);
          if (output.length >= 20) return output;
        }
      }
      return output;
    } catch (err) {
      this.logger.debug(
        `Skipping embedded PDF link extraction: ${err instanceof Error ? err.message : String(err)}`,
      );
      return [];
    }
  }
}
