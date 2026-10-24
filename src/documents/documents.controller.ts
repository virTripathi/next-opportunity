import {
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
} from '@nestjs/common';
import { DocumentsService } from './documents.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import {
  LinkDriveDocumentDto,
  LinkDriveDocumentSchema,
  SaveStorageAccountDto,
  SaveStorageAccountSchema,
} from './dto/documents.dto';

@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly storageRegistry: StorageProviderRegistry,
  ) {}

  @Get('providers')
  getAvailableProviders() {
    return {
      providers: this.storageRegistry.getRegisteredProviders(),
    };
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
