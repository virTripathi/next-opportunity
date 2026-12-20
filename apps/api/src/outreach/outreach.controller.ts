import { z } from 'zod';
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
import { ApiBearerAuth, ApiBody, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireResourceOwnership, RequireStrictJwt } from '../auth/decorators/auth.decorators';
import {
  BindOutreachTargetDto,
  BindOutreachTargetSchema,
  ResolveProfileDto,
  ResolveProfileQuerySchema,
  UpdateOutreachTargetDto,
  UpdateOutreachTargetSchema,
} from './dto/outreach.dto';
import { OutreachService } from './services/outreach.service';
import { OutreachJobsService } from './services/outreach-jobs.service';
import { GmailOAuthService } from './services/gmail-oauth.service';

@ApiTags('Outreach')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('outreach')
export class OutreachController {
  constructor(
    private readonly outreachService: OutreachService,
    private readonly outreachJobsService: OutreachJobsService,
    private readonly gmailOAuthService: GmailOAuthService,
  ) {}

  @Patch('openai-consent')
  setOpenAiConsent(@CurrentUser('id') userId: string, @Body() body: unknown) {
    const { allowed } = z.object({ allowed: z.boolean() }).strict().parse(body);
    return this.outreachService.setOpenAiConsent(userId, allowed);
  }

  @Get('queue')
  @ApiOperation({
    summary: 'Get Morning Connection Queue, Evening Referral Queue, and Outreach Pipeline',
  })
  async getQueue(@CurrentUser('id') userId: string) {
    return this.outreachService.getQueue(userId);
  }

  @Get('resolve')
  @ApiOperation({
    summary:
      'Read-only lookup of LinkedIn/X profile context against active applications and outreach targets',
  })
  @ApiQuery({ name: 'profileUrl', required: true, type: String })
  async resolveProfile(@CurrentUser('id') userId: string, @Query() query: Record<string, unknown>) {
    const validated = ResolveProfileQuerySchema.parse(query);
    return this.outreachService.resolveProfile(userId, validated, { persist: false });
  }

  @Post('resolve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Resolve LinkedIn/X profile context, sync 1st-degree connections/promotions, and generate referral drafts',
  })
  @ApiBody({ type: ResolveProfileDto })
  async resolveAndSyncProfile(@CurrentUser('id') userId: string, @Body() body: ResolveProfileDto) {
    const validated = ResolveProfileQuerySchema.parse(body);
    return this.outreachService.resolveProfile(userId, validated, { persist: true });
  }

  @Post('targets/bind')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Create or update an outreach target from passive browser capture or Side Panel bind',
  })
  @ApiBody({ type: BindOutreachTargetDto })
  async bindTarget(@CurrentUser('id') userId: string, @Body() body: BindOutreachTargetDto) {
    const validated = BindOutreachTargetSchema.parse(body);
    return this.outreachService.bindOrRecordTarget(userId, validated);
  }

  @RequireResourceOwnership('outreach_target')
  @Patch('targets/:id')
  @ApiOperation({
    summary: 'Update outreach target status, draft text, or linked job application',
  })
  @ApiBody({ type: UpdateOutreachTargetDto })
  async updateTarget(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
    @Body() body: UpdateOutreachTargetDto,
  ) {
    const validated = UpdateOutreachTargetSchema.parse(body);
    return this.outreachService.updateTarget(userId, id, validated);
  }

  @Post('jobs/morning/run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Manually trigger Job 1 (Morning Gmail intake & connection queue)',
  })
  async runMorningIntake(@CurrentUser('id') userId: string) {
    return this.outreachJobsService.runMorningIntake(userId);
  }

  @Post('jobs/evening/run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Manually trigger Job 2 (Evening LinkedIn acceptance & referral drafter)',
  })
  async runEveningSync(@CurrentUser('id') userId: string) {
    return this.outreachJobsService.runEveningSync(userId);
  }

  @Get('gmail/auth-url')
  @ApiOperation({
    summary: 'Generate Google OAuth authorization URL for read-only Gmail access',
  })
  getGmailAuthUrl(
    @CurrentUser('id') userId: string,
    @Query('returnUrl') returnUrl?: string,
    @Query('redirectUri') redirectUri?: string,
  ) {
    const url = this.gmailOAuthService.getAuthUrl(userId, returnUrl, redirectUri);
    return { url };
  }

  @Get('gmail/status')
  @ApiOperation({ summary: 'Check connected Gmail account status' })
  async getGmailStatus(@CurrentUser('id') userId: string) {
    return this.gmailOAuthService.getConnectionStatus(userId);
  }

  @Delete('gmail')
  @ApiOperation({ summary: 'Disconnect and revoke Gmail OAuth credentials' })
  async disconnectGmail(@CurrentUser('id') userId: string) {
    return this.gmailOAuthService.disconnect(userId);
  }
}
