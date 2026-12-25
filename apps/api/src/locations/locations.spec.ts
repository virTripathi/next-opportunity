import { deflateRawSync } from 'node:zlib';
import type { CountryOption, LocationOption } from '@runglane/shared-types';
import {
  extractZipTextEntry,
  getRegisterCoverageForCountry,
  normalizeLocationToken,
} from './location-normalizer.util';
import {
  parseAdmin1Tsv,
  parseCities15000Tsv,
  parseCountryInfoTsv,
} from './locations-seeder.service';
import { JobLocationResolverService } from './job-location-resolver.service';
import { LocationsController } from './locations.controller';
import { CountryAliasRecord, LocationsRepository, StateLookupRecord } from './locations.repository';

function createSingleFileZipBuffer(fileName: string, content: string): Buffer {
  const nameBuf = Buffer.from(fileName, 'utf8');
  const rawBuf = Buffer.from(content, 'utf8');
  const compressed = deflateRawSync(rawBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(rawBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(localHeader, 30);

  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(rawBuf.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const centralOffset = localHeader.length + compressed.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);

  return Buffer.concat([localHeader, compressed, centralHeader, eocd]);
}

class InMemoryLocationsRepository extends LocationsRepository {
  private readonly countries: CountryAliasRecord[] = [
    {
      iso2: 'IN',
      name: 'India',
      normalizedName: 'india',
      aliases: ['in', 'india', 'bharat'],
      hasPublicSponsorRegister: false,
    },
    {
      iso2: 'GB',
      name: 'United Kingdom',
      normalizedName: 'united kingdom',
      aliases: ['gb', 'uk', 'united kingdom', 'britain'],
      hasPublicSponsorRegister: true,
    },
    {
      iso2: 'NL',
      name: 'Netherlands',
      normalizedName: 'netherlands',
      aliases: ['nl', 'netherlands', 'holland'],
      hasPublicSponsorRegister: true,
    },
    {
      iso2: 'US',
      name: 'United States',
      normalizedName: 'united states',
      aliases: ['us', 'usa', 'united states'],
      hasPublicSponsorRegister: true,
    },
    {
      iso2: 'CA',
      name: 'Canada',
      normalizedName: 'canada',
      aliases: ['ca', 'canada'],
      hasPublicSponsorRegister: true,
    },
  ];

  private readonly states: StateLookupRecord[] = [
    {
      id: 'IN.19',
      countryIso2: 'IN',
      countryName: 'India',
      code: '19',
      name: 'Karnataka',
      normalizedName: 'karnataka',
    },
    {
      id: 'US.CA',
      countryIso2: 'US',
      countryName: 'United States',
      code: 'CA',
      name: 'California',
      normalizedName: 'california',
    },
  ];

  private readonly cities: Array<LocationOption & { aliases: string[]; normalized: string }> = [
    {
      id: 'city:1277333',
      type: 'city',
      label: 'Bengaluru, Karnataka, India',
      countryIso2: 'IN',
      countryName: 'India',
      stateName: 'Karnataka',
      cityName: 'Bengaluru',
      normalized: 'bengaluru',
      aliases: ['bangalore', 'blr'],
    },
    {
      id: 'city:5391959',
      type: 'city',
      label: 'San Francisco, California, United States',
      countryIso2: 'US',
      countryName: 'United States',
      stateName: 'California',
      cityName: 'San Francisco',
      normalized: 'san francisco',
      aliases: ['sf'],
    },
    {
      id: 'city:2643743',
      type: 'city',
      label: 'London, United Kingdom',
      countryIso2: 'GB',
      countryName: 'United Kingdom',
      stateName: null,
      cityName: 'London',
      normalized: 'london',
      aliases: [],
    },
    {
      id: 'city:2759794',
      type: 'city',
      label: 'Amsterdam, Netherlands',
      countryIso2: 'NL',
      countryName: 'Netherlands',
      stateName: null,
      cityName: 'Amsterdam',
      normalized: 'amsterdam',
      aliases: [],
    },
  ];

  async countCountries(): Promise<number> {
    return this.countries.length;
  }

  async listCountries(): Promise<CountryOption[]> {
    return this.countries.map(({ iso2, name, hasPublicSponsorRegister }) => ({
      iso2,
      name,
      hasPublicSponsorRegister,
    }));
  }

  async listCountriesWithAliases(): Promise<CountryAliasRecord[]> {
    return this.countries;
  }

  async listStatesForLookup(): Promise<StateLookupRecord[]> {
    return this.states;
  }

  async searchLocations(query: string, limit: number): Promise<LocationOption[]> {
    const q = normalizeLocationToken(query);
    return this.cities
      .filter((c) => c.normalized.includes(q) || c.aliases.some((a) => a.includes(q)))
      .slice(0, limit)
      .map(({ aliases: _a, normalized: _n, ...opt }) => opt);
  }

  async findCitiesByNormalizedName(
    normalizedToken: string,
    countryIso2?: string,
  ): Promise<LocationOption[]> {
    return this.cities
      .filter(
        (c) =>
          (!countryIso2 || c.countryIso2 === countryIso2) &&
          (c.normalized === normalizedToken || c.aliases.includes(normalizedToken)),
      )
      .map(({ aliases: _a, normalized: _n, ...opt }) => opt);
  }
}

describe('LocationsModule', () => {
  it('parses GeoNames country, state, and city TSV dumps with aliases', () => {
    const countryRaw = [
      '#ISO\tISO3\tISO-Numeric\tfips\tCountry',
      'IN\tIND\t356\tIN\tIndia\t\t\t\tAS',
      'GB\tGBR\t826\tUK\tUnited Kingdom\t\t\t\tEU',
    ].join('\n');
    const countries = parseCountryInfoTsv(countryRaw);
    expect(countries).toHaveLength(2);
    expect(countries[1].hasPublicSponsorRegister).toBe(true);
    expect(countries[1].searchTerms).toContain('uk');

    const validCountries = new Set(countries.map((c) => c.iso2));
    const states = parseAdmin1Tsv('IN.19\tKarnataka\tKarnataka\t1267701', validCountries);
    expect(states).toHaveLength(1);
    expect(states[0].id).toBe('IN.19');

    const validStates = new Set(states.map((s) => s.id));
    const cityLine = [
      '1277333',
      'Bengaluru',
      'Bengaluru',
      'Bangalore,BLR,Bengaluru',
      '12.97',
      '77.59',
      'P',
      'PPLA',
      'IN',
      '',
      '19',
      '',
      '',
      '',
      '8443675',
    ].join('\t');
    const cities = parseCities15000Tsv(cityLine, validCountries, validStates);
    expect(cities).toHaveLength(1);
    expect(cities[0].stateId).toBe('IN.19');
    expect(cities[0].searchTerms).toContain('bangalore');
  });

  it('extracts UTF-8 text from a deflated ZIP archive buffer', () => {
    const zip = createSingleFileZipBuffer('cities15000.txt', '1277333\tBengaluru\n');
    expect(extractZipTextEntry(zip, '.txt')).toBe('1277333\tBengaluru\n');
  });

  it('resolves ambiguous city/state/country strings accurately', async () => {
    const resolver = new JobLocationResolverService(new InMemoryLocationsRepository());

    const london = await resolver.resolve('London, UK');
    expect(london.countryIso2).toBe('GB');
    expect(london.cityName).toBe('London');
    expect(london.isGlobalRemote).toBe(false);

    const sf = await resolver.resolve('San Francisco, CA');
    expect(sf.countryIso2).toBe('US');
    expect(sf.stateName).toBe('California');

    const blr = await resolver.resolve('Bengaluru, IN');
    expect(blr.countryIso2).toBe('IN');
    expect(blr.cityName).toBe('Bengaluru');

    const blrAlias = await resolver.resolve('Bangalore');
    expect(blrAlias.countryIso2).toBe('IN');
    expect(blrAlias.cityName).toBe('Bengaluru');

    const globalRemote = await resolver.resolve('Remote', 'remote');
    expect(globalRemote.isRemote).toBe(true);
    expect(globalRemote.isGlobalRemote).toBe(true);
    expect(globalRemote.countryIso2).toBeNull();

    const nlRemote = await resolver.resolve('Remote - Netherlands', 'remote');
    expect(nlRemote.countryIso2).toBe('NL');
    expect(nlRemote.isGlobalRemote).toBe(false);
  });

  it('serves search and country endpoints via LocationsController', async () => {
    const controller = new LocationsController(new InMemoryLocationsRepository());
    const countries = await controller.listCountries();
    expect(countries.length).toBeGreaterThanOrEqual(4);

    const blrResults = await controller.searchLocations('Bangalore', '10');
    expect(blrResults[0]?.id).toBe('city:1277333');
    expect(await controller.searchLocations('   ', '10')).toEqual([]);
  });

  it('maps register coverage accurately', () => {
    expect(getRegisterCoverageForCountry('GB')).toBe('active_register');
    expect(getRegisterCoverageForCountry('US')).toBe('historical_dataset');
    expect(getRegisterCoverageForCountry('DE')).toBe('no_public_register');
    expect(getRegisterCoverageForCountry(null)).toBe('unknown');
  });
});
