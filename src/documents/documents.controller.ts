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
import { FileInterceptor } from '@nestjs/platform-express';
import { DocumentsService } from './documents.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import {
  CreateDocumentDto,
  CreateDocumentSchema,
  LinkDriveDocumentDto,
  LinkDriveDocumentSchema,
  SaveStorageAccountDto,
  SaveStorageAccountSchema,
  UploadDocumentSchema,
} from './dto/documents.dto';

export interface UploadedFileObject {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly storageRegistry: StorageProviderRegistry,
  ) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  async createDocument(@Body() body: CreateDocumentDto, @Query('userId') userId?: string) {
    const validated = CreateDocumentSchema.parse(body);
    const resolvedUserId = userId || 'default-user';
    return this.documentsService.createDocument(resolvedUserId, validated);
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.CREATED)
  async uploadFile(
    @UploadedFile() file: UploadedFileObject,
    @Body() body: Record<string, unknown>,
    @Query('userId') userId?: string,
  ) {
    if (!file) {
      throw new BadRequestException('A file is required in multipart field "file"');
    }
    const resolvedUserId = userId || 'default-user';
    const parsed = UploadDocumentSchema.parse({
      title: body.title || file.originalname,
      type: body.type,
      targetRole: body.targetRole,
      isPrimary: body.isPrimary === 'true' || body.isPrimary === true,
      storageProvider: body.storageProvider,
    });
    return this.documentsService.uploadDocument(resolvedUserId, parsed, {
      name: file.originalname,
      buffer: file.buffer,
      mimeType: file.mimetype || 'application/octet-stream',
    });
  }

  @Get('providers')
  getAvailableProviders() {
    return {
      providers: this.storageRegistry.getRegisteredProviders(),
    };
  }

  @Get('google/auth-url')
  async getGoogleAuthUrl(@Query('redirectUri') redirectUri?: string) {
    const url = await this.documentsService.getGoogleAuthUrl(redirectUri);
    return { url };
  }

  @Get('google/callback')
  async handleGoogleCallback(
    @Query('code') code: string,
    @Query('userId') userId?: string,
    @Query('redirectUri') redirectUri?: string,
  ) {
    if (!code) {
      throw new Error('Authorization code is required in Google OAuth callback');
    }
    const resolvedUserId = userId || 'default-user';
    return this.documentsService.handleGoogleOAuthCallback(resolvedUserId, code, redirectUri);
  }

  @Get()
  async listDocuments(@Query('userId') userId?: string, @Query('type') type?: string) {
    // Default to 'default-user' if single-user mode
    const resolvedUserId = userId || 'default-user';
    return this.documentsService.listDocuments(resolvedUserId, type);
  }

  @Get(':id')
  async getDocument(@Param('id') id: string) {
    return this.documentsService.getDocumentById(id);
  }

  @Post('link-drive')
  @HttpCode(HttpStatus.CREATED)
  async linkDriveDocument(@Body() body: LinkDriveDocumentDto, @Query('userId') userId?: string) {
    const validated = LinkDriveDocumentSchema.parse(body);
    const resolvedUserId = userId || 'default-user';
    return this.documentsService.linkDriveDocument(resolvedUserId, validated);
  }

  @Post('sync/:id')
  @HttpCode(HttpStatus.OK)
  async syncDocument(@Param('id') id: string) {
    return this.documentsService.syncDocument(id);
  }

  @Patch(':id/primary')
  async setPrimary(@Param('id') id: string) {
    return this.documentsService.setPrimaryDocument(id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteDocument(
    @Param('id') id: string,
    @Query('deleteFromStorage') deleteFromStorage?: string,
  ) {
    const shouldDelete = deleteFromStorage === 'true';
    await this.documentsService.deleteDocument(id, shouldDelete);
  }

  @Post('storage-accounts')
  @HttpCode(HttpStatus.CREATED)
  async saveStorageAccount(@Body() body: SaveStorageAccountDto, @Query('userId') userId?: string) {
    const validated = SaveStorageAccountSchema.parse(body);
    const resolvedUserId = userId || 'default-user';
    return this.documentsService.saveStorageAccount(resolvedUserId, validated);
  }

  @Get('storage-accounts')
  async listStorageAccounts(@Query('userId') userId?: string) {
    const resolvedUserId = userId || 'default-user';
    return this.documentsService.listStorageAccounts(resolvedUserId);
  }
}
