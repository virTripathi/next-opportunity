import { BadRequestException } from '@nestjs/common';
import * as path from 'node:path';
import { PdfParserService } from './pdf-parser.service';

export type SupportedDocumentKind = 'pdf' | 'text';

const SUPPORTED_TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.json', '.csv']);
const UNSUPPORTED_WORD_EXTENSIONS = new Set(['.docx', '.doc']);
const ZIP_MAGIC_HEADER = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/**
 * Validates that an uploaded or stored document is a supported plain-text or PDF format,
 * failing fast on Word (.doc/.docx), ZIP archives, or arbitrary binary payloads.
 */
export function assertSupportedDocumentFormat(input: {
  fileName?: string;
  mimeType?: string;
  buffer?: Buffer;
}): SupportedDocumentKind {
  const mime = (input.mimeType ?? '').toLowerCase();
  const ext = path.extname(input.fileName ?? '').toLowerCase();

  if (
    UNSUPPORTED_WORD_EXTENSIONS.has(ext) ||
    mime.includes('wordprocessingml') ||
    mime === 'application/msword'
  ) {
    throw new BadRequestException(
      'Unsupported file format: Word (.doc/.docx) files are not supported. Please upload a .pdf, .txt, or .md file.',
    );
  }

  if (
    input.buffer &&
    input.buffer.length >= 4 &&
    input.buffer.subarray(0, 4).equals(ZIP_MAGIC_HEADER)
  ) {
    throw new BadRequestException(
      'Unsupported binary ZIP/.docx archive detected. Please upload a .pdf, .txt, or .md file.',
    );
  }

  if (mime === 'application/pdf' || mime.includes('pdf') || ext === '.pdf') {
    return 'pdf';
  }

  const isTextLike =
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/vnd.google-apps.document' ||
    SUPPORTED_TEXT_EXTENSIONS.has(ext);

  if (isTextLike) {
    if (input.buffer && input.buffer.includes(0)) {
      throw new BadRequestException(
        'Unsupported binary content in document payload. Please upload valid plain text or PDF.',
      );
    }
    return 'text';
  }

  if (input.buffer && !input.buffer.includes(0)) {
    return 'text';
  }

  throw new BadRequestException(
    `Unsupported document format "${ext || mime || 'unknown'}". Supported formats: .pdf, .txt, .md.`,
  );
}

/**
 * Shared text extraction strategy for supported PDF and UTF-8 text documents.
 */
export async function extractPlainTextFromDocumentBuffer(input: {
  fileName?: string;
  mimeType?: string;
  buffer: Buffer;
  pdfParser?: PdfParserService;
}): Promise<string> {
  const kind = assertSupportedDocumentFormat(input);

  if (kind === 'pdf') {
    if (!input.pdfParser) {
      throw new BadRequestException('PDF parser service is unavailable to extract PDF text');
    }
    try {
      return await input.pdfParser.extractText(input.buffer);
    } catch {
      throw new BadRequestException('Could not read uploaded PDF file content as text');
    }
  }

  return input.buffer.toString('utf8');
}

export const SAFE_MIME_TYPE_REGEX =
  /^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]{0,63}\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]{0,63}$/;

/**
 * Validates that a MIME type is a safe RFC 6838 type/subtype token without CR/LF or parameter injection.
 */
export function isSafeMimeType(value: string): boolean {
  return SAFE_MIME_TYPE_REGEX.test(value);
}
