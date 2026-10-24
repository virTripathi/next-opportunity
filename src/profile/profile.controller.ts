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
import { ProfileService } from './profile.service';
import {
  CreateExperienceDto,
  CreateExperienceSchema,
  UpdateExperienceDto,
  UpdateExperienceSchema,
  UpsertProfileDto,
  UpsertProfileSchema,
} from './dto/profile.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireResourceOwnership } from '../auth/decorators/auth.decorators';

@Controller('profile')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  async getProfile(@CurrentUser('id') userId: string) {
    return this.profileService.getProfile(userId);
  }

  @Put()
  async updateProfile(@Body() body: UpsertProfileDto, @CurrentUser('id') userId: string) {
    const validated = UpsertProfileSchema.parse(body);
    return this.profileService.upsertProfile(userId, validated);
  }

  @Get('experiences')
  async listExperiences(@CurrentUser('id') userId: string) {
    return this.profileService.listExperiences(userId);
  }

  @Post('experiences')
  @HttpCode(HttpStatus.CREATED)
  async addExperience(@Body() body: CreateExperienceDto, @CurrentUser('id') userId: string) {
    const validated = CreateExperienceSchema.parse(body);
    return this.profileService.addExperience(userId, validated);
  }

  @RequireResourceOwnership('experience')
  @Put('experiences/:id')
  async updateExperience(@Param('id') id: string, @Body() body: UpdateExperienceDto) {
    const validated = UpdateExperienceSchema.parse(body);
    return this.profileService.updateExperience(id, validated);
  }

  @RequireResourceOwnership('experience')
  @Delete('experiences/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteExperience(@Param('id') id: string) {
    await this.profileService.deleteExperience(id);
  }
}
