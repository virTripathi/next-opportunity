import { z } from 'zod';

export const DocumentTypeEnum = z.enum(['cv', 'cover_letter_draft', 'portfolio', 'other']);

export const UploadDocumentSchema = z.object({
  type: DocumentTypeEnum.default('cv'),
  title: z.string().min(1, 'Title is required'),
  targetRole: z.string().optional(),
  isPrimary: z.boolean().default(false),
  storageProvider: z.enum(['google_drive', 's3', 'local']).optional(),
});

export type UploadDocumentDto = z.infer<typeof UploadDocumentSchema>;

export const LinkDriveDocumentSchema = z.object({
  type: DocumentTypeEnum.default('cv'),
  title: z.string().min(1, 'Title is required'),
  targetRole: z.string().optional(),
  isPrimary: z.boolean().default(false),
  driveFileId: z.string().min(1, 'driveFileId is required'),
  driveFileName: z.string().min(1, 'driveFileName is required'),
  driveMimeType: z.string().default('application/pdf'),
  webViewLink: z.string().url().optional(),
  extractedText: z.string().optional(),
});

export type LinkDriveDocumentDto = z.infer<typeof LinkDriveDocumentSchema>;

export const SaveStorageAccountSchema = z.object({
  provider: z.enum(['google_drive', 's3', 'local']),
  accountIdentifier: z.string().min(1, 'accountIdentifier (e.g. email or bucket) is required'),
  isDefault: z.boolean().default(true),
  credentials: z.record(z.unknown()),
});

export type SaveStorageAccountDto = z.infer<typeof SaveStorageAccountSchema>;
