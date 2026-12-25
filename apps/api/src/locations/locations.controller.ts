import { Controller, Get, HttpStatus, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { CountryOption, LocationOption } from '@runglane/shared-types';
import { RequireStrictJwt } from '../auth/decorators/auth.decorators';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';
import { parseBoundedIntParam } from '../common/validation/query-params.util';
import { CountryOptionDto, LocationOptionDto } from './dto/locations.dto';
import { LocationsRepository } from './locations.repository';

@ApiTags('Locations')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('locations')
export class LocationsController {
  constructor(private readonly locationsRepo: LocationsRepository) {}

  @Get('countries')
  @ApiOperation({
    summary: 'List normalized countries',
    description: 'Returns countries from the location directory for authorized-country selection.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Countries retrieved successfully',
    type: CountryOptionDto,
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async listCountries(): Promise<CountryOption[]> {
    return this.locationsRepo.listCountries();
  }

  @Get('search')
  @ApiOperation({
    summary: 'Search normalized countries, states, and cities',
    description:
      'Matches primary names and aliases (e.g. Bangalore -> Bengaluru, UK -> United Kingdom).',
  })
  @ApiQuery({ name: 'q', required: true, description: 'Location search query' })
  @ApiQuery({ name: 'limit', required: false, description: 'Max results (1-50, default 15)' })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'Matching locations retrieved successfully',
    type: LocationOptionDto,
    isArray: true,
  })
  @ApiStandardErrorResponse(HttpStatus.UNAUTHORIZED, 'Authentication required', 'UNAUTHORIZED')
  async searchLocations(
    @Query('q') query = '',
    @Query('limit') limitRaw?: string,
  ): Promise<LocationOption[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      return [];
    }
    const limit = parseBoundedIntParam(limitRaw, {
      name: 'limit',
      defaultValue: 15,
      min: 1,
      max: 50,
    });
    return this.locationsRepo.searchLocations(trimmed, limit);
  }
}
