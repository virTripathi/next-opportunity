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
  Query,
} from '@nestjs/common';
import { ProfileService } from './profile.service';
import {
  CreateExperienceDto,
  CreateExperienceSchema,
  UpdateExperienceDto,
  UpdateExperienceSchema,
  UpsertProfileDto,
  UpsertProfileSchema,
} from './dto/profile.dto';

@Controller('profile')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  async getProfile(@Query('userId') userId?: string) {
    const resolvedUserId = userId || 'default-user';
    return this.profileService.getProfile(resolvedUserId);
  }

  @Put()
  async updateProfile(@Body() body: UpsertProfileDto, @Query('userId') userId?: string) {
    const validated = UpsertProfileSchema.parse(body);
    const resolvedUserId = userId || 'default-user';
    return this.profileService.upsertProfile(resolvedUserId, validated);
  }

  @Get('experiences')
  async listExperiences(@Query('userId') userId?: string) {
    const resolvedUserId = userId || 'default-user';
    return this.profileService.listExperiences(resolvedUserId);
  }

  @Post('experiences')
  @HttpCode(HttpStatus.CREATED)
  async addExperience(@Body() body: CreateExperienceDto, @Query('userId') userId?: string) {
    const validated = CreateExperienceSchema.parse(body);
    const resolvedUserId = userId || 'default-user';
    return this.profileService.addExperience(resolvedUserId, validated);
  }

  @Put('experiences/:id')
  async updateExperience(@Param('id') id: string, @Body() body: UpdateExperienceDto) {
    const validated = UpdateExperienceSchema.parse(body);
    return this.profileService.updateExperience(id, validated);
  }

  @Delete('experiences/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteExperience(@Param('id') id: string) {
    await this.profileService.deleteExperience(id);
  }
}
