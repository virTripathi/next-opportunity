import type { CountryOption, LocationOption } from '@runglane/shared-types';

export interface CountryAliasRecord {
  iso2: string;
  name: string;
  normalizedName: string;
  aliases: string[];
  hasPublicSponsorRegister: boolean;
}

export interface StateLookupRecord {
  id: string;
  countryIso2: string;
  countryName: string;
  code: string;
  name: string;
  normalizedName: string;
}

export abstract class LocationsRepository {
  abstract countCountries(): Promise<number>;
  abstract listCountries(): Promise<CountryOption[]>;
  abstract listCountriesWithAliases(): Promise<CountryAliasRecord[]>;
  abstract listStatesForLookup(): Promise<StateLookupRecord[]>;
  abstract searchLocations(query: string, limit: number): Promise<LocationOption[]>;
  abstract findCitiesByNormalizedName(
    normalizedToken: string,
    countryIso2?: string,
  ): Promise<LocationOption[]>;
}
