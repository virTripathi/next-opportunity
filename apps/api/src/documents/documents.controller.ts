import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
  Optional,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { DocumentsService } from './documents.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { PdfParserService } from './extraction/pdf-parser.service';
import {
  assertSupportedDocumentFormat,
  extractPlainTextFromDocumentBuffer,
} from './extraction/document-format.util';
import { GmailOAuthService } from '../outreach/services/gmail-oauth.service';
import {
  CreateDocumentDto,
  CreateDocumentSchema,
  DocumentResponseDto,
  GoogleAuthUrlResponseDto,
  GoogleOAuthCallbackSuccessDto,
  LinkDriveDocumentDto,
  LinkDriveDocumentSchema,
  ParsePreviewBodySchema,
  SaveStorageAccountDto,
  SaveStorageAccountSchema,
  StorageAccountResponseDto,
  StorageProvidersResponseDto,
  UploadDocumentFileDto,
  UploadDocumentSchema,
} from './dto/documents.dto';
import {
  ApplyExtractionDto,
  ApplyExtractionResponseDto,
  ApplyExtractionSchema,
  DocumentExtractionResultDto,
} from './dto/extraction.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import {
  Public,
  RequireResourceOwnership,
  RequireStrictJwt,
} from '../auth/decorators/auth.decorators';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';

export interface UploadedFileObject {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/**
 * OWASP A04: Maximum document size allowed for in-memory upload buffering (10MB).
 * Prevents memory exhaustion / DoS from oversized multipart uploads.
 */
const MAX_DOCUMENT_FILE_SIZE = 10 * 1024 * 1024;

/**
 * OWASP A01: Defend against Open Redirect attacks in OAuth callback.
 * Ensures the target returnUrl belongs to trusted origins (localhost, 127.0.0.1, or FRONTEND_URL).
 */
function isAllowedRedirectUrl(targetUrl: string): boolean {
  try {
    // Allow strictly relative app paths (e.g. '/', '/dashboard'), reject '//evil.com' and '/\evil.com'
    if (targetUrl.startsWith('/')) {
      return /^\/(?:[^/\\]|$)/.test(targetUrl);
    }
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (
      process.env.NODE_ENV !== 'production' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname.endsWith('.localhost'))
    ) {
      return true;
    }
    const frontendUrl = process.env.FRONTEND_URL;
    if (frontendUrl) {
      const allowedOrigin = new URL(frontendUrl).origin;
      if (parsed.origin === allowedOrigin) {
        return true;
      }
    }
    const corsOrigins = (process.env.CORS_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const origin of corsOrigins) {
      try {
        if (parsed.origin === new URL(origin).origin) {
          return true;
        }
      } catch {
        // Ignore malformed entry
      }
    }
    return false;
  } catch {
    return false;
  }
}

function assertTrustedRedirectUri(redirectUri?: string): void {
  if (!redirectUri) {
    return;
  }
  const configured = process.env.GOOGLE_REDIRECT_URI?.trim();
  if (!configured || redirectUri !== configured) {
    throw new BadRequestException('Untrusted OAuth redirectUri parameter');
  }
}

@ApiTags('Documents')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly storageRegistry: StorageProviderRegistry,
    @Optional() private readonly pdfParser?: PdfParserService,
    @Optional() private readonly gmailOAuthService?: GmailOAuthService,
  ) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create document via text or base64',
    description:
      'Creates a CV, portfolio, or cover letter document from raw text or base64 and persists it to the configured storage provider.',
  })
  @ApiBody({ type: CreateDocumentDto })
  @ApiStandardResponse({
    status: HttpStatus.CREATED,
    description: 'Document created successfully',
    type: DocumentResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on document fields',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async createDocument(@Body() body: CreateDocumentDto, @CurrentUser('id') userId: string) {
    const validated = CreateDocumentSchema.parse(body);
    return this.documentsService.createDocument(userId, validated);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_DOCUMENT_FILE_SIZE },
    }),
  )
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Upload document file (multipart/form-data)',
    description:
      'Uploads a resume/cover-letter file (.pdf, .txt, .md), stores it via Google Drive or Local storage, and extracts plain text for ranking.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: UploadDocumentFileDto })
  @ApiStandardResponse({
    status: HttpStatus.CREATED,
    description: 'File uploaded and parsed successfully',
    type: DocumentResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Missing file or invalid parameters',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async uploadFile(
    @UploadedFile() file: UploadedFileObject,
    @Body() body: Record<string, unknown>,
    @CurrentUser('id') userId: string,
  ) {
    if (!file) {
      throw new BadRequestException('A file is required in multipart field "file"');
    }
    assertSupportedDocumentFormat({
      fileName: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
    });
    const parsed = UploadDocumentSchema.parse({
      title: body.title || file.originalname,
      type: body.type,
      targetRole: body.targetRole,
      isPrimary: body.isPrimary === 'true' || body.isPrimary === true,
      storageProvider: body.storageProvider,
    });
    return this.documentsService.uploadDocument(userId, parsed, {
      name: file.originalname,
      buffer: file.buffer,
      mimeType: file.mimetype || 'application/octet-stream',
    });
  }

  @Post('parse-preview')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_DOCUMENT_FILE_SIZE },
    }),
  )
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Parse preview for ad-hoc file or text',
    description:
      'Extracts candidate entities and computes diff against profile/preferences without persisting the document.',
  })
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Preview extraction and reconciliation result',
    type: DocumentExtractionResultDto,
  })
  @ApiStandardErrorResponse(HttpStatus.BAD_REQUEST, 'Missing text or file payload', 'BAD_REQUEST')
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async parsePreview(
    @CurrentUser('id') userId: string,
    @UploadedFile() file?: UploadedFileObject,
    @Body() body?: Record<string, unknown>,
  ) {
    if (file) {
      const text = await extractPlainTextFromDocumentBuffer({
        fileName: file.originalname,
        mimeType: file.mimetype,
        buffer: file.buffer,
        pdfParser: this.pdfParser,
      });
      return this.documentsService.parsePreview(userId, text, file.originalname);
    }

    if (body && typeof body === 'object' && 'text' in body) {
      const validated = ParsePreviewBodySchema.parse(body);
      return this.documentsService.parsePreview(userId, validated.text, validated.title);
    }

    throw new BadRequestException(
      'Either a file upload in field "file" or JSON body with "text" is required for parse preview',
    );
  }

  @Get('providers')
  @ApiOperation({
    summary: 'List available storage providers',
    description:
      'Returns all registered and available document storage connectors (Google Drive, Local FS).',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'List of registered providers',
    type: StorageProvidersResponseDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  getAvailableProviders() {
    return {
      providers: this.storageRegistry.getRegisteredProviders(),
    };
  }

  @Get('storage-accounts')
  @ApiOperation({
    summary: 'List connected storage accounts',
    description:
      'Returns registered storage accounts for candidate without exposing encrypted secret keys.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'List of connected storage accounts',
    type: StorageAccountResponseDto,
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async listStorageAccounts(@CurrentUser('id') userId: string) {
    return this.documentsService.listStorageAccounts(userId);
  }

  @Get('google/auth-url')
  @ApiOperation({
    summary: 'Generate Google OAuth authorization URL',
    description:
      'Produces the consent URL for authorizing NextOpportunity to manage resumes in Google Drive.',
  })
  @ApiQuery({
    name: 'returnUrl',
    required: false,
    description: 'Frontend URL to redirect back to after Google OAuth consent',
  })
  @ApiQuery({
    name: 'redirectUri',
    required: false,
    description: 'Optional custom OAuth callback URI (defaults to GOOGLE_REDIRECT_URI in .env)',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'OAuth consent URL',
    type: GoogleAuthUrlResponseDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getGoogleAuthUrl(
    @CurrentUser('id') userId?: string,
    @Query('returnUrl') returnUrl?: string,
    @Query('redirectUri') redirectUri?: string,
  ) {
    assertTrustedRedirectUri(redirectUri);
    const url = await this.documentsService.getGoogleAuthUrl(userId, returnUrl, redirectUri);
    return { url };
  }

  @Public()
  @Get('google/callback')
  @ApiOperation({
    summary: 'Exchange Google OAuth callback authorization code',
    description:
      'Exchanges code for tokens, creates NextOpportunity Drive folder, and stores encrypted credentials.',
  })
  @ApiQuery({
    name: 'code',
    required: true,
    description: 'Authorization code returned by Google consent screen',
  })
  @ApiQuery({ name: 'state', required: false, description: 'Encrypted OAuth state parameter' })
  @ApiQuery({ name: 'redirectUri', required: false, description: 'Original callback URI' })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Google Drive connected successfully',
    type: GoogleOAuthCallbackSuccessDto,
  })
  @ApiStandardErrorResponse(HttpStatus.BAD_REQUEST, 'Missing authorization code', 'BAD_REQUEST')
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async handleGoogleCallback(
    @Query('code') code: string,
    @CurrentUser('id') currentUserId: string | undefined,
    @Query('state') state: string | undefined,
    @Query('redirectUri') redirectUri: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!code) {
      throw new BadRequestException('Authorization code is required in Google OAuth callback');
    }

    assertTrustedRedirectUri(redirectUri);

    if (!state) {
      throw new BadRequestException('OAuth state parameter is required');
    }

    const decrypted = this.documentsService.decryptOAuthState(state);
    if (!decrypted) {
      throw new BadRequestException('Invalid or expired OAuth state parameter');
    }

    const userId = decrypted.userId ?? currentUserId;
    let returnUrl = decrypted.returnUrl;
    const purpose = (decrypted as { purpose?: 'google_drive' | 'google_gmail' }).purpose;

    const fallbackOrigin = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(
      /\/+$/,
      '',
    );

    // Fallback: If returnUrl is missing, resolve from referer header or default to frontend origin
    if (!returnUrl) {
      const referer = req.headers['referer'] || req.headers['referrer'];
      if (referer) {
        try {
          returnUrl = new URL(String(referer)).origin;
        } catch {
          returnUrl = String(referer);
        }
      } else {
        returnUrl = fallbackOrigin;
      }
    }

    if (!userId) {
      throw new UnauthorizedException('Authentication required to link Google account');
    }

    if (purpose === 'google_gmail') {
      if (!this.gmailOAuthService) {
        throw new BadRequestException('Gmail OAuth service is unavailable');
      }
      await this.gmailOAuthService.handleCallback(userId, code, redirectUri);
    } else {
      await this.documentsService.handleGoogleOAuthCallback(userId, code, redirectUri);
    }

    // OWASP A01: Defend against Open Redirect by validating returnUrl against trusted origins
    const safeTargetUrl = returnUrl && isAllowedRedirectUrl(returnUrl) ? returnUrl : fallbackOrigin;

    try {
      const target = safeTargetUrl.startsWith('/')
        ? new URL(safeTargetUrl, fallbackOrigin)
        : new URL(safeTargetUrl);
      target.searchParams.set(
        purpose === 'google_gmail' ? 'gmail_connected' : 'drive_connected',
        'true',
      );
      return res.redirect(target.toString());
    } catch {
      return res.redirect(fallbackOrigin);
    }
  }

  @Get()
  @ApiOperation({
    summary: 'List candidate documents',
    description: 'Retrieves all document records belonging to the authenticated candidate.',
  })
  @ApiQuery({
    name: 'type',
    required: false,
    enum: ['cv', 'cover_letter_draft', 'portfolio', 'other'],
    description: 'Filter by document type',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'List of documents',
    type: DocumentResponseDto,
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async listDocuments(@CurrentUser('id') userId: string, @Query('type') type?: string) {
    return this.documentsService.listDocuments(userId, type);
  }

  @RequireResourceOwnership('document')
  @Get(':id')
  @ApiOperation({
    summary: 'Get document by ID',
    description:
      'Retrieves document metadata, extracted plain text, and storage coordinates. Enforces ownership authorization.',
  })
  @ApiParam({ name: 'id', description: 'Document UUID' })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Document found',
    type: DocumentResponseDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(
    HttpStatus.FORBIDDEN,
    'Access denied: document belongs to another user',
    'FORBIDDEN',
  )
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Document not found', 'NOT_FOUND')
  async getDocument(@Param('id') id: string) {
    return this.documentsService.getDocumentById(id);
  }

  @Post('link-drive')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Link existing Google Drive file',
    description: 'Links an existing Google Drive file directly into the candidate profile.',
  })
  @ApiBody({ type: LinkDriveDocumentDto })
  @ApiStandardResponse({
    status: HttpStatus.CREATED,
    description: 'Document linked successfully',
    type: DocumentResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on drive link fields',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async linkDriveDocument(@Body() body: LinkDriveDocumentDto, @CurrentUser('id') userId: string) {
    const validated = LinkDriveDocumentSchema.parse(body);
    return this.documentsService.linkDriveDocument(userId, validated);
  }

  @RequireResourceOwnership('document')
  @Post('sync/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Synchronize document from external storage',
    description:
      'Re-syncs file content and refreshes extracted text from Google Drive or local storage.',
  })
  @ApiParam({ name: 'id', description: 'Document UUID' })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Document synced successfully',
    type: DocumentResponseDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.FORBIDDEN, 'Access denied', 'FORBIDDEN')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Document not found', 'NOT_FOUND')
  async syncDocument(@Param('id') id: string) {
    return this.documentsService.syncDocument(id);
  }

  @Post('jobs/:jobId/workspace')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create or update per-job application workspace in Drive or local storage',
    description:
      'Creates a dedicated application folder containing markdown dossiers (job_overview.md, tailored_pitch.md) in the user Google Drive or local storage.',
  })
  @ApiParam({ name: 'jobId', description: 'Target job UUID' })
  @ApiStandardResponse({
    status: HttpStatus.CREATED,
    description: 'Application workspace created successfully',
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Job not found', 'NOT_FOUND')
  async createJobWorkspace(@Param('jobId') jobId: string, @CurrentUser('id') userId: string) {
    return this.documentsService.createJobApplicationWorkspace(userId, jobId);
  }

  @RequireResourceOwnership('document')
  @Post(':id/extract')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Extract entities and generate profile diff',
    description:
      'Parses document using hybrid AI extraction engine, deduces skills/titles/seniority, and computes diff against candidate profile without mutating state unless autoApply=true.',
  })
  @ApiParam({ name: 'id', description: 'Document UUID' })
  @ApiQuery({
    name: 'autoApply',
    required: false,
    type: Boolean,
    description: 'Automatically merge new skills and preferences if true',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Document extraction and profile diff completed',
    type: DocumentExtractionResultDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.FORBIDDEN, 'Access denied', 'FORBIDDEN')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Document not found', 'NOT_FOUND')
  async extractDocument(
    @Param('id') id: string,
    @CurrentUser('id') userId: string,
    @Query('autoApply') autoApply?: string,
  ) {
    const shouldAutoApply = autoApply === 'true';
    return this.documentsService.extractDocument(userId, id, shouldAutoApply);
  }

  @RequireResourceOwnership('document')
  @Post(':id/apply-extraction')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Apply candidate-approved extraction to profile and preferences',
    description:
      'Persists candidate-approved skills, seniority, target roles, and work modes to UserProfile and synchronizes SearchPreferences.',
  })
  @ApiParam({ name: 'id', description: 'Document UUID' })
  @ApiBody({ type: ApplyExtractionDto })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Approved extraction successfully merged into profile and preferences',
    type: ApplyExtractionResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on extraction payload',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.FORBIDDEN, 'Access denied', 'FORBIDDEN')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Document not found', 'NOT_FOUND')
  async applyExtraction(
    @Param('id') id: string,
    @Body() body: ApplyExtractionDto,
    @CurrentUser('id') userId: string,
  ) {
    const validated = ApplyExtractionSchema.parse(body);
    return this.documentsService.applyExtraction(userId, id, validated);
  }

  @RequireResourceOwnership('document')
  @Patch(':id/primary')
  @ApiOperation({
    summary: 'Designate document as primary',
    description: 'Marks document as active primary resume/portfolio for AI ranking context.',
  })
  @ApiParam({ name: 'id', description: 'Document UUID' })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Document set as primary',
    type: DocumentResponseDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.FORBIDDEN, 'Access denied', 'FORBIDDEN')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Document not found', 'NOT_FOUND')
  async setPrimary(@Param('id') id: string) {
    return this.documentsService.setPrimaryDocument(id);
  }

  @RequireResourceOwnership('document')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete document',
    description:
      'Deletes document record and optionally deletes the physical file from remote storage.',
  })
  @ApiParam({ name: 'id', description: 'Document UUID' })
  @ApiQuery({
    name: 'deleteFromStorage',
    required: false,
    type: Boolean,
    description: 'Also remove file from Google Drive or local filesystem',
  })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Document deleted successfully' })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(HttpStatus.FORBIDDEN, 'Access denied', 'FORBIDDEN')
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Document not found', 'NOT_FOUND')
  async deleteDocument(
    @Param('id') id: string,
    @Query('deleteFromStorage') deleteFromStorage?: string,
  ) {
    const shouldDelete = deleteFromStorage === 'true';
    await this.documentsService.deleteDocument(id, shouldDelete);
  }

  @Post('storage-accounts')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Connect storage account credentials',
    description: 'Saves credentials encrypted with AES-256-GCM. Secret values are never returned.',
  })
  @ApiBody({ type: SaveStorageAccountDto })
  @ApiStandardResponse({
    status: HttpStatus.CREATED,
    description: 'Storage account configured successfully',
    type: StorageAccountResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on storage credentials',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async saveStorageAccount(@Body() body: SaveStorageAccountDto, @CurrentUser('id') userId: string) {
    const validated = SaveStorageAccountSchema.parse(body);
    return this.documentsService.saveStorageAccount(userId, validated);
  }

  @Delete('storage-accounts/:provider')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Disconnect storage account and revoke access',
    description:
      'Revokes granted OAuth tokens with upstream provider (e.g. Google) and deletes the stored account credentials.',
  })
  @ApiParam({ name: 'provider', description: 'Storage provider identifier (e.g., google_drive)' })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Storage account disconnected and revoked successfully',
  })
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Storage account not found', 'NOT_FOUND')
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async disconnectStorageAccount(
    @Param('provider') provider: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.documentsService.disconnectStorageAccount(userId, provider);
  }
}
