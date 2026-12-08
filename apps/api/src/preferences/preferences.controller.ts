import { Body, Controller, Get, HttpStatus, Put, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PreferencesService } from './preferences.service';
import { UpdatePreferencesPayloadDto } from './dto/preferences.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireStrictJwt } from '../auth/decorators/auth.decorators';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';

@ApiTags('Preferences')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('preferences')
export class PreferencesController {
  constructor(private readonly preferencesService: PreferencesService) {}

  @Get()
  @ApiOperation({
    summary: 'Get search preferences and ranking weights',
    description:
      'Retrieves user search preferences including configurable ranking weights. Auto-initializes on first access.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Search preferences retrieved successfully',
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async getPreferences(@CurrentUser('id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.preferencesService.findOrCreateForUser(userId);
  }

  @Put()
  @ApiOperation({
    summary: 'Update search preferences and ranking weights',
    description:
      'Updates search preferences and custom ranking weights for the authenticated user.',
  })
  @ApiBody({ type: UpdatePreferencesPayloadDto })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Search preferences updated successfully',
  })
  @ApiStandardErrorResponse(
    HttpStatus.BAD_REQUEST,
    'Validation error on preferences or weights',
    'BAD_REQUEST',
  )
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async updatePreferences(
    @Body() body: UpdatePreferencesPayloadDto,
    @CurrentUser('id') userId?: string,
  ) {
    if (!userId) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.preferencesService.updateForUser(userId, body);
  }
}
