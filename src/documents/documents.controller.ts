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
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireResourceOwnership } from '../auth/decorators/auth.decorators';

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
  async createDocument(@Body() body: CreateDocumentDto, @CurrentUser('id') userId: string) {
    const validated = CreateDocumentSchema.parse(body);
    return this.documentsService.createDocument(userId, validated);
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.CREATED)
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
    @CurrentUser('id') userId: string,
    @Query('redirectUri') redirectUri?: string,
  ) {
    if (!code) {
      throw new BadRequestException('Authorization code is required in Google OAuth callback');
    }
    return this.documentsService.handleGoogleOAuthCallback(userId, code, redirectUri);
  }

  @Get()
  async listDocuments(@CurrentUser('id') userId: string, @Query('type') type?: string) {
    return this.documentsService.listDocuments(userId, type);
  }

  @RequireResourceOwnership('document')
  @Get(':id')
  async getDocument(@Param('id') id: string) {
    return this.documentsService.getDocumentById(id);
  }

  @Post('link-drive')
  @HttpCode(HttpStatus.CREATED)
  async linkDriveDocument(@Body() body: LinkDriveDocumentDto, @CurrentUser('id') userId: string) {
    const validated = LinkDriveDocumentSchema.parse(body);
    return this.documentsService.linkDriveDocument(userId, validated);
  }

  @RequireResourceOwnership('document')
  @Post('sync/:id')
  @HttpCode(HttpStatus.OK)
  async syncDocument(@Param('id') id: string) {
    return this.documentsService.syncDocument(id);
  }

  @RequireResourceOwnership('document')
  @Patch(':id/primary')
  async setPrimary(@Param('id') id: string) {
    return this.documentsService.setPrimaryDocument(id);
  }

  @RequireResourceOwnership('document')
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
  async saveStorageAccount(@Body() body: SaveStorageAccountDto, @CurrentUser('id') userId: string) {
    const validated = SaveStorageAccountSchema.parse(body);
    return this.documentsService.saveStorageAccount(userId, validated);
  }

  @Get('storage-accounts')
  async listStorageAccounts(@CurrentUser('id') userId: string) {
    return this.documentsService.listStorageAccounts(userId);
  }
}
