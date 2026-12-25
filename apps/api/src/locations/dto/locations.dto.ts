import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { CountryOption, LocationOption, LocationType } from '@runglane/shared-types';

export class LocationOptionDto implements LocationOption {
  @ApiProperty({ example: 'city:1277333' })
  id!: string;

  @ApiProperty({ enum: ['country', 'state', 'city'], example: 'city' })
  type!: LocationType;

  @ApiProperty({ example: 'Bengaluru, Karnataka, India' })
  label!: string;

  @ApiProperty({ example: 'IN' })
  countryIso2!: string;

  @ApiProperty({ example: 'India' })
  countryName!: string;

  @ApiPropertyOptional({ example: 'Karnataka', nullable: true })
  stateName?: string | null;

  @ApiPropertyOptional({ example: 'Bengaluru', nullable: true })
  cityName?: string | null;
}

export class CountryOptionDto implements CountryOption {
  @ApiProperty({ example: 'IN' })
  iso2!: string;

  @ApiProperty({ example: 'India' })
  name!: string;

  @ApiPropertyOptional({ example: false })
  hasPublicSponsorRegister?: boolean;
}
