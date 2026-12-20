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
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ProfileService } from './profile.service';
import {
  CreateExperienceDto,
  CreateExperienceSchema,
  ExperienceResponseDto,
  OnboardingReadinessDto,
  ProfileResponseDto,
  UpdateExperienceDto,
  UpdateExperienceSchema,
  UpsertProfileDto,
  UpsertProfileSchema,
} from './dto/profile.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireResourceOwnership, RequireStrictJwt } from '../auth/decorators/auth.decorators';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';

@ApiTags('Profile')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('profile')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  @ApiOperation({
    summary: 'Get candidate profile',
    description:
      'Retrieves the authenticated candidate profile, skills, and target job preferences. Auto-initializes on first access.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Candidate profile found',
    type: ProfileResponseDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getProfile(@CurrentUser('id') userId: string) {
    return this.profileService.getProfile(userId);
  }

  @Get('readiness')
  @ApiOperation({
    summary: 'Get onboarding and AI capability readiness',
    description:
      'Returns whether profile criteria, CV document, and free first-CV extraction allowance are ready, plus server AI mode metadata.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Readiness summary',
    type: OnboardingReadinessDto,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getReadiness(@CurrentUser('id') userId: string) {
    return this.profileService.getReadiness(userId);
  }

  @Put()
  @ApiOperation({
    summary: 'Upsert candidate profile',
    description:
      'Creates or updates the candidate career profile, target preferences, and skill list.',
  })
  @ApiBody({ type: UpsertProfileDto })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Profile updated successfully',
    type: ProfileResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on profile fields',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async updateProfile(@Body() body: UpsertProfileDto, @CurrentUser('id') userId: string) {
    const validated = UpsertProfileSchema.parse(body);
    return this.profileService.upsertProfile(userId, validated);
  }

  @Get('experiences')
  @ApiOperation({
    summary: 'List work experiences and projects',
    description:
      'Retrieves all chronological experiences and projects associated with the candidate profile.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'List of experience entries',
    type: ExperienceResponseDto,
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async listExperiences(@CurrentUser('id') userId: string) {
    return this.profileService.listExperiences(userId);
  }

  @Post('experiences')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Add an experience entry',
    description: 'Creates a new work, project, contract, or open-source experience entry.',
  })
  @ApiBody({ type: CreateExperienceDto })
  @ApiStandardResponse({
    status: HttpStatus.CREATED,
    description: 'Experience created successfully',
    type: ExperienceResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on experience payload',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async addExperience(@Body() body: CreateExperienceDto, @CurrentUser('id') userId: string) {
    const validated = CreateExperienceSchema.parse(body);
    return this.profileService.addExperience(userId, validated);
  }

  @RequireResourceOwnership('experience')
  @Put('experiences/:id')
  @ApiOperation({
    summary: 'Update an experience entry',
    description: 'Updates an existing experience record. Enforces ownership authorization.',
  })
  @ApiParam({ name: 'id', description: 'Experience UUID' })
  @ApiBody({ type: UpdateExperienceDto })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Experience updated successfully',
    type: ExperienceResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on update payload',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(
    HttpStatus.FORBIDDEN,
    'Access denied: resource belongs to another user',
    'FORBIDDEN',
  )
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Experience not found', 'NOT_FOUND')
  async updateExperience(@Param('id') id: string, @Body() body: UpdateExperienceDto) {
    const validated = UpdateExperienceSchema.parse(body);
    return this.profileService.updateExperience(id, validated);
  }

  @RequireResourceOwnership('experience')
  @Delete('experiences/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete an experience entry',
    description: 'Deletes an experience record permanently. Enforces ownership authorization.',
  })
  @ApiParam({ name: 'id', description: 'Experience UUID' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT, description: 'Experience deleted successfully' })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  @ApiStandardErrorResponse(
    HttpStatus.FORBIDDEN,
    'Access denied: resource belongs to another user',
    'FORBIDDEN',
  )
  @ApiStandardErrorResponse(HttpStatus.NOT_FOUND, 'Experience not found', 'NOT_FOUND')
  async deleteExperience(@Param('id') id: string) {
    await this.profileService.deleteExperience(id);
  }
}
