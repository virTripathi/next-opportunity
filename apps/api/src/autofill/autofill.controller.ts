import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  ServiceUnavailableException,
  UseGuards,
  Optional,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { RequireResourceOwnership, RequireStrictJwt } from '../auth/decorators/auth.decorators';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { StrictJwtAuthGuard } from '../auth/guards/strict-jwt-auth.guard';
import { ResourceOwnershipGuard } from '../auth/guards/resource-ownership.guard';
import { DocumentsService } from '../documents/documents.service';
import { AutofillService } from './autofill.service';
import { AutofillAiService } from './autofill-ai.service';
import {
  AiSuggestDto,
  AiSuggestSchema,
  BatchSaveApplicationAnswersDto,
  BatchSaveApplicationAnswersSchema,
  CertificationSchema,
  CreateCertificationDto,
  CreateEducationDto,
  CreateLanguageDto,
  EducationSchema,
  LanguageSchema,
  SyncFromCvDto,
  SyncFromCvSchema,
  UpdateCertificationDto,
  UpdateCertificationSchema,
  UpdateEducationDto,
  UpdateEducationSchema,
  UpdateLanguageDto,
  UpdateLanguageSchema,
  UpsertAutofillProfileDto,
  UpsertAutofillProfileSchema,
} from './dto/autofill-profile.dto';

/**
 * Strictly requires Bearer JWT on every route (zero x-extension-key fallback).
 */
@ApiTags('Autofill')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@UseGuards(StrictJwtAuthGuard)
@Controller('autofill')
export class AutofillController {
  constructor(
    private readonly autofillService: AutofillService,
    @Optional() private readonly autofillAiService?: AutofillAiService,
    @Optional() private readonly documentsService?: DocumentsService,
  ) {}

  @Get('profile-bundle')
  @ApiOperation({
    summary: 'Get complete deterministic autofill profile bundle',
    description:
      'Returns extended contact, address, work authorization, optional encrypted EEO choices, education, certifications, languages, experiences, and candidate CV documents.',
  })
  async getProfileBundle(@CurrentUser('id') userId: string) {
    return this.autofillService.getProfileBundle(userId);
  }

  @Post('sync-from-cv')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Parse uploaded CV and sync missing autofill profile fields non-destructively',
  })
  @ApiBody({ type: SyncFromCvDto, required: false })
  async syncFromCv(@CurrentUser('id') userId: string, @Body() body?: SyncFromCvDto) {
    if (!this.documentsService) {
      throw new ServiceUnavailableException('Document service unavailable');
    }
    const validated = SyncFromCvSchema.parse(body ?? {});
    const syncReport = await this.documentsService.syncCvToAutofillProfile(
      userId,
      validated.documentId,
    );
    const bundle = await this.autofillService.getProfileBundle(userId);
    return { syncReport, bundle };
  }

  @RequireResourceOwnership('document')
  @UseGuards(StrictJwtAuthGuard, ResourceOwnershipGuard)
  @Get('resumes/:id/file')
  @ApiOperation({
    summary: 'Fetch owned CV binary payload as base64 for browser <input type="file"> autofill',
  })
  @ApiParam({ name: 'id', description: 'Document UUID' })
  async getResumeFile(@CurrentUser('id') userId: string, @Param('id') id: string) {
    if (!this.documentsService) {
      throw new ServiceUnavailableException('Document service unavailable');
    }
    const downloaded = await this.documentsService.downloadDocumentFile(userId, id);
    return {
      id,
      fileName: downloaded.fileName,
      mimeType: downloaded.mimeType,
      base64: downloaded.buffer.toString('base64'),
    };
  }

  @Put('profile')
  @ApiOperation({ summary: 'Upsert extended autofill profile and optional EEO choices' })
  @ApiBody({ type: UpsertAutofillProfileDto })
  async upsertProfile(@CurrentUser('id') userId: string, @Body() body: UpsertAutofillProfileDto) {
    const validated = UpsertAutofillProfileSchema.parse(body);
    return this.autofillService.upsertAutofillProfile(userId, validated);
  }

  @Post('education')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add education record for autofill' })
  @ApiBody({ type: CreateEducationDto })
  async createEducation(@CurrentUser('id') userId: string, @Body() body: CreateEducationDto) {
    const validated = EducationSchema.parse(body);
    return this.autofillService.createEducation(userId, validated);
  }

  @RequireResourceOwnership('education')
  @Put('education/:id')
  @ApiOperation({ summary: 'Update education record' })
  @ApiParam({ name: 'id', description: 'Education UUID' })
  @ApiBody({ type: UpdateEducationDto })
  async updateEducation(@Param('id') id: string, @Body() body: UpdateEducationDto) {
    const validated = UpdateEducationSchema.parse(body);
    return this.autofillService.updateEducation(id, validated);
  }

  @RequireResourceOwnership('education')
  @Delete('education/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete education record' })
  @ApiParam({ name: 'id', description: 'Education UUID' })
  async deleteEducation(@Param('id') id: string) {
    await this.autofillService.deleteEducation(id);
  }

  @Post('certifications')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add certification or license record for autofill' })
  @ApiBody({ type: CreateCertificationDto })
  async createCertification(
    @CurrentUser('id') userId: string,
    @Body() body: CreateCertificationDto,
  ) {
    const validated = CertificationSchema.parse(body);
    return this.autofillService.createCertification(userId, validated);
  }

  @RequireResourceOwnership('certification')
  @Put('certifications/:id')
  @ApiOperation({ summary: 'Update certification record' })
  @ApiParam({ name: 'id', description: 'Certification UUID' })
  @ApiBody({ type: UpdateCertificationDto })
  async updateCertification(@Param('id') id: string, @Body() body: UpdateCertificationDto) {
    const validated = UpdateCertificationSchema.parse(body);
    return this.autofillService.updateCertification(id, validated);
  }

  @RequireResourceOwnership('certification')
  @Delete('certifications/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete certification record' })
  @ApiParam({ name: 'id', description: 'Certification UUID' })
  async deleteCertification(@Param('id') id: string) {
    await this.autofillService.deleteCertification(id);
  }

  @Post('languages')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add language proficiency record for autofill' })
  @ApiBody({ type: CreateLanguageDto })
  async createLanguage(@CurrentUser('id') userId: string, @Body() body: CreateLanguageDto) {
    const validated = LanguageSchema.parse(body);
    return this.autofillService.createLanguage(userId, validated);
  }

  @RequireResourceOwnership('language')
  @Put('languages/:id')
  @ApiOperation({ summary: 'Update language proficiency record' })
  @ApiParam({ name: 'id', description: 'Language UUID' })
  @ApiBody({ type: UpdateLanguageDto })
  async updateLanguage(@Param('id') id: string, @Body() body: UpdateLanguageDto) {
    const validated = UpdateLanguageSchema.parse(body);
    return this.autofillService.updateLanguage(id, validated);
  }

  @RequireResourceOwnership('language')
  @Delete('languages/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete language proficiency record' })
  @ApiParam({ name: 'id', description: 'Language UUID' })
  async deleteLanguage(@Param('id') id: string) {
    await this.autofillService.deleteLanguage(id);
  }

  @Post('ai-suggest')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Draft answers for unresolved autofill fields using CV, preferences, and job context',
  })
  @ApiBody({ type: AiSuggestDto })
  async suggestFields(@CurrentUser('id') userId: string, @Body() body: AiSuggestDto) {
    if (!this.autofillAiService) {
      throw new ServiceUnavailableException('Autofill AI service unavailable');
    }
    const validated = AiSuggestSchema.parse(body);
    return this.autofillAiService.suggestFields(userId, validated);
  }

  @Get('answers')
  @ApiOperation({ summary: 'List saved reusable application answers' })
  async listAnswers(@CurrentUser('id') userId: string) {
    return this.autofillService.listApplicationAnswers(userId);
  }

  @Post('answers/batch')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Save or update submitted form answers for future deterministic reuse' })
  @ApiBody({ type: BatchSaveApplicationAnswersDto })
  async saveAnswersBatch(
    @CurrentUser('id') userId: string,
    @Body() body: BatchSaveApplicationAnswersDto,
  ) {
    const validated = BatchSaveApplicationAnswersSchema.parse(body);
    return this.autofillService.saveApplicationAnswersBatch(userId, validated);
  }

  @RequireResourceOwnership('applicationAnswer')
  @UseGuards(StrictJwtAuthGuard, ResourceOwnershipGuard)
  @Delete('answers/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete saved application answer' })
  @ApiParam({ name: 'id', description: 'ApplicationAnswer UUID' })
  async deleteAnswer(@Param('id') id: string) {
    await this.autofillService.deleteApplicationAnswer(id);
  }
}
