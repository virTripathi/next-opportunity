import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HttpUrlSchema, type UserDocument } from '@runglane/shared-types';
import { SAFE_MIME_TYPE_REGEX } from '../extraction/document-format.util';

export const DocumentTypeEnum = z.enum(['cv', 'cover_letter_draft', 'portfolio', 'other']);

export const UploadDocumentSchema = z.object({
  type: DocumentTypeEnum.default('cv'),
  title: z.string().min(1, 'Title is required'),
  targetRole: z.string().optional(),
  isPrimary: z.boolean().default(false),
  storageProvider: z.enum(['google_drive', 'local']).optional(),
  skipAutoSync: z.boolean().optional(),
});

export type UploadDocumentDto = z.infer<typeof UploadDocumentSchema>;

export class UploadDocumentFileDto {
  @ApiProperty({
    type: 'string',
    format: 'binary',
    description: 'Document file (.pdf, .txt, .md)',
  })
  file!: unknown;

  @ApiPropertyOptional({ example: 'Principal Architect CV', description: 'Document title' })
  title?: string;

  @ApiPropertyOptional({
    example: 'cv',
    enum: ['cv', 'cover_letter_draft', 'portfolio', 'other'],
    default: 'cv',
    description: 'Document category',
  })
  type?: 'cv' | 'cover_letter_draft' | 'portfolio' | 'other';

  @ApiPropertyOptional({
    example: 'Staff Backend Engineer',
    description: 'Target role specialization',
  })
  targetRole?: string;

  @ApiPropertyOptional({
    example: true,
    default: false,
    description: 'Designate as active primary document for this type',
  })
  isPrimary?: boolean;

  @ApiPropertyOptional({
    example: 'google_drive',
    enum: ['google_drive', 'local'],
    description: 'Target storage provider',
  })
  storageProvider?: 'google_drive' | 'local';

  @ApiPropertyOptional({
    example: false,
    default: false,
    description: 'Skip automatic post-upload autofill extraction pass',
  })
  skipAutoSync?: boolean;
}

export const LinkDriveDocumentSchema = z.object({
  type: DocumentTypeEnum.default('cv'),
  title: z.string().min(1, 'Title is required'),
  targetRole: z.string().optional(),
  isPrimary: z.boolean().default(false),
  driveFileId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/, 'Invalid Google Drive file ID format'),
  driveFileName: z.string().min(1, 'driveFileName is required'),
  driveMimeType: z.string().default('application/pdf'),
  webViewLink: HttpUrlSchema.optional(),
  extractedText: z.string().optional(),
});

export class LinkDriveDocumentDto {
  @ApiPropertyOptional({
    example: 'cv',
    enum: ['cv', 'cover_letter_draft', 'portfolio', 'other'],
    default: 'cv',
  })
  type: 'cv' | 'cover_letter_draft' | 'portfolio' | 'other' = 'cv';

  @ApiProperty({ example: 'Cloud Architect Resume', description: 'Title of the linked document' })
  title!: string;

  @ApiPropertyOptional({ example: 'Cloud Architect', description: 'Target role' })
  targetRole?: string;

  @ApiPropertyOptional({ example: false, default: false, description: 'Mark as primary document' })
  isPrimary: boolean = false;

  @ApiProperty({ example: '1A2b3C4d5E6f_DriveFileId', description: 'Google Drive file ID' })
  driveFileId!: string;

  @ApiProperty({ example: 'Resume_2026.pdf', description: 'Google Drive file name' })
  driveFileName!: string;

  @ApiPropertyOptional({ example: 'application/pdf', default: 'application/pdf' })
  driveMimeType: string = 'application/pdf';

  @ApiPropertyOptional({
    example: 'https://drive.google.com/file/d/1A2b3C4d5E6f_DriveFileId/view',
    description: 'Web view link',
  })
  webViewLink?: string;

  @ApiPropertyOptional({ description: 'Pre-extracted plain text if available' })
  extractedText?: string;
}

export const CreateDocumentSchema = z
  .object({
    type: DocumentTypeEnum.default('cv'),
    title: z.string().min(1, 'Title is required'),
    content: z.string().optional(),
    fileBase64: z.string().optional(),
    fileName: z.string().optional(),
    mimeType: z.string().regex(SAFE_MIME_TYPE_REGEX, 'Invalid MIME type').default('text/markdown'),
    targetRole: z.string().optional(),
    isPrimary: z.boolean().default(false),
    storageProvider: z.enum(['google_drive', 'local']).optional(),
  })
  .refine((data) => data.content !== undefined || data.fileBase64 !== undefined, {
    message: 'Either "content" (string) or "fileBase64" (base64 string) must be provided',
    path: ['content'],
  });

export class CreateDocumentDto {
  @ApiPropertyOptional({
    example: 'cv',
    enum: ['cv', 'cover_letter_draft', 'portfolio', 'other'],
    default: 'cv',
  })
  type?: 'cv' | 'cover_letter_draft' | 'portfolio' | 'other';

  @ApiProperty({ example: 'Markdown Resume 2026', description: 'Document title' })
  title!: string;

  @ApiPropertyOptional({
    example: '# Jane Doe\n\nExperienced Backend Engineer...',
    description: 'Raw plain text or markdown content',
  })
  content?: string;

  @ApiPropertyOptional({
    example: 'JVBERi0xLjQKJcTl8uXr...',
    description: 'Base64 encoded binary payload (for PDF upload)',
  })
  fileBase64?: string;

  @ApiPropertyOptional({ example: 'resume.md', description: 'File name with extension' })
  fileName?: string;

  @ApiPropertyOptional({
    example: 'text/markdown',
    default: 'text/markdown',
    description: 'MIME type',
  })
  mimeType?: string;

  @ApiPropertyOptional({
    example: 'Staff Backend Engineer',
    description: 'Target job role specialization',
  })
  targetRole?: string;

  @ApiPropertyOptional({ example: true, default: false, description: 'Mark as primary document' })
  isPrimary?: boolean;

  @ApiPropertyOptional({
    example: 'google_drive',
    enum: ['google_drive', 'local'],
    description: 'Storage provider',
  })
  storageProvider?: 'google_drive' | 'local';
}

export type CreateDocumentInput = z.input<typeof CreateDocumentSchema>;

// ---------------------------------------------------------------------------
// Provider Credentials & Accounts
// ---------------------------------------------------------------------------

export const GoogleDriveCredentialsSchema = z.object({
  accessToken: z.string().min(1, 'accessToken is required'),
  refreshToken: z.string().optional(),
  tokenExpiry: z.string().datetime().optional().or(z.date().optional()),
  appFolderId: z.string().optional(),
});

export class GoogleDriveCredentialsDto {
  @ApiProperty({ example: 'ya29.a0AfH6SMA...', description: 'Google OAuth access token' })
  accessToken!: string;

  @ApiPropertyOptional({ example: '1//0gM5...', description: 'Google OAuth refresh token' })
  refreshToken?: string;

  @ApiPropertyOptional({
    example: '2026-10-25T12:00:00.000Z',
    description: 'Access token expiration date',
  })
  tokenExpiry?: string | Date;

  @ApiPropertyOptional({
    example: '1FolderIdXYZ',
    description: 'Designated Google Drive app folder ID',
  })
  appFolderId?: string;
}

export const LocalCredentialsSchema = z.object({
  baseDir: z.string().optional(),
});

export class LocalCredentialsDto {
  @ApiPropertyOptional({
    example: './data/documents',
    description: 'Base directory path for local storage',
  })
  baseDir?: string;
}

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

export class SaveStorageAccountDto {
  @ApiProperty({
    example: 'google_drive',
    enum: ['google_drive', 'local'],
    description: 'Storage provider identifier',
  })
  provider!: 'google_drive' | 'local';

  @ApiProperty({
    example: 'candidate@gmail.com',
    description: 'Account email or local storage identifier',
  })
  accountIdentifier!: string;

  @ApiPropertyOptional({
    example: true,
    default: true,
    description: 'Set as active default provider',
  })
  isDefault?: boolean;

  @ApiProperty({
    description: 'Provider-specific credentials (Google OAuth or Local filesystem config)',
    oneOf: [
      { $ref: '#/components/schemas/GoogleDriveCredentialsDto' },
      { $ref: '#/components/schemas/LocalCredentialsDto' },
    ],
  })
  credentials!: GoogleDriveCredentialsDto | LocalCredentialsDto;
}

export const GoogleOAuthCallbackSchema = z.object({
  code: z.string().min(1, 'Authorization code is required'),
});

export class GoogleOAuthCallbackDto {
  @ApiProperty({
    example: '4/0AVHEtk6...',
    description: 'OAuth 2.0 authorization code from Google',
  })
  code!: string;
}

// ---------------------------------------------------------------------------
// Response DTOs
// ---------------------------------------------------------------------------

export class DocumentResponseDto implements UserDocument<Date> {
  @ApiProperty({
    example: 'doc_550e8400-e29b-41d4-a716-446655440000',
    description: 'Document UUID',
  })
  id!: string;

  @ApiProperty({
    example: 'usr_8c22ab88-6677-44aa-99aa-123456789abc',
    description: 'Owner User ID',
  })
  userId!: string;

  @ApiProperty({ example: 'cv', enum: ['cv', 'cover_letter_draft', 'portfolio', 'other'] })
  type!: string;

  @ApiProperty({ example: 'Principal Architect CV' })
  title!: string;

  @ApiPropertyOptional({ example: 'Principal Architect', nullable: true })
  targetRole?: string | null;

  @ApiProperty({ example: true })
  isPrimary!: boolean;

  @ApiProperty({ example: 'google_drive', enum: ['google_drive', 'local'] })
  storageProvider!: string;

  @ApiProperty({ example: '1DriveFileIdXYZ_987' })
  storageKey!: string;

  @ApiPropertyOptional({ example: '1FolderIdABC', nullable: true })
  storageLocation?: string | null;

  @ApiProperty({ example: 'Principal_Architect_CV.pdf' })
  fileName!: string;

  @ApiProperty({ example: 'application/pdf' })
  mimeType!: string;

  @ApiPropertyOptional({ example: 124800, nullable: true })
  fileSize?: number | null;

  @ApiPropertyOptional({ example: 'e2fc714c4727ee9395f324cd2e7f331f', nullable: true })
  fileHash?: string | null;

  @ApiPropertyOptional({
    example: 'https://drive.google.com/file/d/1DriveFileIdXYZ_987/view',
    nullable: true,
  })
  webViewUrl?: string | null;

  @ApiPropertyOptional({ example: '# Jane Doe\n\nPrincipal Software Architect...', nullable: true })
  extractedText?: string | null;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  lastSyncedAt!: Date;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  updatedAt!: Date;
}

export class StorageAccountResponseDto {
  @ApiProperty({ example: 'acc_550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiProperty({ example: 'usr_8c22ab88-6677-44aa-99aa-123456789abc' })
  userId!: string;

  @ApiProperty({ example: 'google_drive', enum: ['google_drive', 'local'] })
  provider!: string;

  @ApiProperty({ example: 'candidate@gmail.com' })
  accountIdentifier!: string;

  @ApiProperty({ example: true })
  isDefault!: boolean;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  updatedAt!: Date;
}

export class StorageProvidersResponseDto {
  @ApiProperty({
    example: ['google_drive', 'local'],
    type: [String],
    description: 'Registered active storage providers',
  })
  providers!: string[];
}

export class GoogleAuthUrlResponseDto {
  @ApiProperty({
    example: 'https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=...',
    description: 'Google OAuth 2.0 authorization URL for user consent',
  })
  url!: string;
}

export class GoogleOAuthCallbackSuccessDto {
  @ApiProperty({ example: 'success' })
  status!: string;

  @ApiProperty({ example: 'Google Drive account connected successfully!' })
  message!: string;

  @ApiProperty({ type: StorageAccountResponseDto })
  account!: StorageAccountResponseDto;
}

export const ParsePreviewBodySchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'text must not be empty')
    .max(200_000, 'text must not exceed 200,000 characters'),
  title: z.string().trim().max(300, 'title must not exceed 300 characters').optional(),
});
