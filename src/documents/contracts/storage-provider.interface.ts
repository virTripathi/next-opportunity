export interface StorageFileDescriptor {
  storageProvider: 'google_drive' | 'local';
  storageKey: string; // Drive fileId or local path
  storageLocation?: string; // Drive parent folderId or local dir
  fileName: string;
  mimeType: string;
  fileSize?: number;
  fileHash?: string; // MD5 or SHA256 checksum
  webViewUrl?: string; // Direct link or presigned URL
  storageMetadata?: Record<string, unknown>; // Extra metadata (e.g. Drive rev, file checksum)
}

export interface UploadFileInput {
  name: string;
  buffer: Buffer;
  mimeType: string;
  folderOrBucket?: string;
}

export interface StorageProvider {
  readonly providerName: string;

  /**
   * Uploads a file buffer to the underlying storage provider.
   */
  upload(
    file: UploadFileInput,
    credentials?: Record<string, unknown>,
  ): Promise<StorageFileDescriptor>;

  /**
   * Downloads binary buffer from the underlying storage provider.
   */
  download(storageKey: string, credentials?: Record<string, unknown>): Promise<Buffer>;

  /**
   * Extracts clean plain-text/markdown content for LLM ranking and prompt injection.
   */
  extractText(
    storageKey: string,
    mimeType: string,
    credentials?: Record<string, unknown>,
  ): Promise<string>;

  /**
   * Deletes a file from the underlying storage provider.
   */
  delete(storageKey: string, credentials?: Record<string, unknown>): Promise<void>;

  /**
   * Returns a web viewer or download URL.
   */
  getViewerUrl?(storageKey: string, credentials?: Record<string, unknown>): Promise<string>;
}
