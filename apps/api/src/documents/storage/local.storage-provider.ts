import { Injectable, Logger, Optional } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import {
  StorageFileDescriptor,
  StorageProvider,
  UploadFileInput,
} from '../contracts/storage-provider.interface';
import { PdfParserService } from '../extraction/pdf-parser.service';

/**
 * LocalStorageProvider — stores documents on the local filesystem.
 * Useful for local development, offline runs, and automated testing.
 */
@Injectable()
export class LocalStorageProvider implements StorageProvider {
  readonly providerName = 'local';
  private readonly logger = new Logger(LocalStorageProvider.name);
  private readonly baseDir = path.resolve(process.cwd(), 'data', 'documents');

  constructor(@Optional() private pdfParser?: PdfParserService) {
    if (!this.pdfParser) {
      this.pdfParser = new PdfParserService();
    }
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
  }

  async upload(file: UploadFileInput): Promise<StorageFileDescriptor> {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const uniqueKey = `${Date.now()}_${safeName}`;
    const targetPath = path.join(this.baseDir, uniqueKey);

    await fs.promises.writeFile(targetPath, file.buffer);
    const hash = crypto.createHash('sha256').update(file.buffer).digest('hex');

    this.logger.log(`Uploaded local file: ${uniqueKey} (${file.buffer.length} bytes)`);

    return {
      storageProvider: 'local',
      storageKey: uniqueKey,
      storageLocation: this.baseDir,
      fileName: file.name,
      mimeType: file.mimeType,
      fileSize: file.buffer.length,
      fileHash: hash,
      webViewUrl: `file://${targetPath}`,
    };
  }

  async download(storageKey: string): Promise<Buffer> {
    const filePath = path.join(this.baseDir, path.basename(storageKey));
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found in local storage: ${storageKey}`);
    }
    return fs.promises.readFile(filePath);
  }

  async extractText(storageKey: string, mimeType: string): Promise<string> {
    const buffer = await this.download(storageKey);
    const isPdf =
      mimeType === 'application/pdf' ||
      mimeType.includes('pdf') ||
      storageKey.toLowerCase().endsWith('.pdf');

    if (isPdf && this.pdfParser) {
      return this.pdfParser.extractText(buffer);
    }

    if (mimeType.includes('text') || mimeType.includes('json') || mimeType.includes('markdown')) {
      return buffer.toString('utf8');
    }
    // For other binary documents in local storage, attempt utf8 string conversion with fallback
    return buffer.toString('utf8');
  }

  async delete(storageKey: string): Promise<void> {
    const filePath = path.join(this.baseDir, path.basename(storageKey));
    if (fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath);
      this.logger.log(`Deleted local file: ${storageKey}`);
    }
  }

  async getViewerUrl(storageKey: string): Promise<string> {
    const filePath = path.join(this.baseDir, path.basename(storageKey));
    return `file://${filePath}`;
  }
}
