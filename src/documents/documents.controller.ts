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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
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
import {
  CreateDocumentDto,
  CreateDocumentSchema,
  DocumentResponseDto,
  GoogleAuthUrlResponseDto,
  GoogleOAuthCallbackSuccessDto,
  LinkDriveDocumentDto,
  LinkDriveDocumentSchema,
  SaveStorageAccountDto,
  SaveStorageAccountSchema,
  StorageAccountResponseDto,
  StorageProvidersResponseDto,
  UploadDocumentFileDto,
  UploadDocumentSchema,
} from './dto/documents.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireResourceOwnership } from '../auth/decorators/auth.decorators';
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

@ApiTags('Documents')
@ApiBearerAuth('bearerAuth')
@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly storageRegistry: StorageProviderRegistry,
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
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Upload document file (multipart/form-data)',
    description:
      'Uploads a resume/cover-letter file (.pdf, .txt, .md, .docx), stores it via Google Drive or Local storage, and extracts plain text for ranking.',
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

  @Get('google/auth-url')
  @ApiOperation({
    summary: 'Generate Google OAuth authorization URL',
    description:
      'Produces the consent URL for authorizing NextOpportunity to manage resumes in Google Drive.',
  })
  @ApiQuery({
    name: 'redirectUri',
    required: false,
    description: 'Optional custom OAuth callback URI',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'OAuth consent URL',
    type: GoogleAuthUrlResponseDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getGoogleAuthUrl(@Query('redirectUri') redirectUri?: string) {
    const url = await this.documentsService.getGoogleAuthUrl(redirectUri);
    return { url };
  }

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
    @CurrentUser('id') userId: string,
    @Query('redirectUri') redirectUri?: string,
  ) {
    if (!code) {
      throw new BadRequestException('Authorization code is required in Google OAuth callback');
    }
    return this.documentsService.handleGoogleOAuthCallback(userId, code, redirectUri);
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
}
