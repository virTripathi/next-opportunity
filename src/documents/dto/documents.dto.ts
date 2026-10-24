import { z } from 'zod';

export const DocumentTypeEnum = z.enum(['cv', 'cover_letter_draft', 'portfolio', 'other']);

export const UploadDocumentSchema = z.object({
  type: DocumentTypeEnum.default('cv'),
  title: z.string().min(1, 'Title is required'),
  targetRole: z.string().optional(),
  isPrimary: z.boolean().default(false),
  storageProvider: z.enum(['google_drive', 'local']).optional(),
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

export const CreateDocumentSchema = z
  .object({
    type: DocumentTypeEnum.default('cv'),
    title: z.string().min(1, 'Title is required'),
    content: z.string().optional(),
    fileBase64: z.string().optional(),
    fileName: z.string().optional(),
    mimeType: z.string().default('text/markdown'),
    targetRole: z.string().optional(),
    isPrimary: z.boolean().default(false),
    storageProvider: z.enum(['google_drive', 'local']).optional(),
  })
  .refine((data) => data.content !== undefined || data.fileBase64 !== undefined, {
    message: 'Either "content" (string) or "fileBase64" (base64 string) must be provided',
    path: ['content'],
  });

export type CreateDocumentDto = z.infer<typeof CreateDocumentSchema>;
export type CreateDocumentInput = z.input<typeof CreateDocumentSchema>;

// ---------------------------------------------------------------------------
// Provider-Specific Credentials (Discriminated Union)
// ---------------------------------------------------------------------------

export const GoogleDriveCredentialsSchema = z.object({
  accessToken: z.string().min(1, 'accessToken is required'),
  refreshToken: z.string().optional(),
  tokenExpiry: z.string().datetime().optional().or(z.date().optional()),
  appFolderId: z.string().optional(),
});

export const LocalCredentialsSchema = z.object({
  baseDir: z.string().optional(),
});

export const SaveStorageAccountSchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('google_drive'),
    accountIdentifier: z.string().min(1, 'Google account email is required'),
    isDefault: z.boolean().default(true),
    credentials: GoogleDriveCredentialsSchema,
  }),
  z.object({
    provider: z.literal('local'),
    accountIdentifier: z.string().default('local-fs'),
    isDefault: z.boolean().default(true),
    credentials: LocalCredentialsSchema.default({}),
  }),
]);

export type SaveStorageAccountDto = z.infer<typeof SaveStorageAccountSchema>;

export const GoogleOAuthCallbackSchema = z.object({
  code: z.string().min(1, 'Authorization code is required'),
});

export type GoogleOAuthCallbackDto = z.infer<typeof GoogleOAuthCallbackSchema>;
