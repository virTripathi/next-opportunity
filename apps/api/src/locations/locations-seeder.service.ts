import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { HttpClientService } from '../common/http/http-client.service';
import { PrismaService } from '../storage/prisma.service';
import {
  CITY_ALIASES,
  COUNTRY_ALIASES,
  PUBLIC_SPONSOR_REGISTER_COUNTRIES,
} from './locations.constants';
import {
  buildSearchTerms,
  extractZipTextEntry,
  normalizeLocationToken,
} from './location-normalizer.util';

export interface ParsedCountryRow {
  iso2: string;
  iso3: string | null;
  name: string;
  normalizedName: string;
  aliases: string;
  searchTerms: string;
  hasPublicSponsorRegister: boolean;
}

export interface ParsedStateRow {
  id: string;
  countryIso2: string;
  code: string;
  name: string;
  normalizedName: string;
  searchTerms: string;
}

export interface ParsedCityRow {
  id: string;
  countryIso2: string;
  stateId: string | null;
  name: string;
  normalizedName: string;
  population: number;
  aliases: string;
  searchTerms: string;
}

export interface LocationSeedSummary {
  countries: number;
  states: number;
  cities: number;
  skipped: boolean;
}

const GEONAMES_COUNTRIES_URL = 'https://download.geonames.org/export/dump/countryInfo.txt';
const GEONAMES_ADMIN1_URL = 'https://download.geonames.org/export/dump/admin1CodesASCII.txt';
const GEONAMES_CITIES15000_URL = 'https://download.geonames.org/export/dump/cities15000.zip';

export function parseCountryInfoTsv(raw: string): ParsedCountryRow[] {
  const rows: ParsedCountryRow[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const cols = line.split('\t');
    const iso2 = (cols[0] ?? '').trim().toUpperCase();
    const iso3 = (cols[1] ?? '').trim().toUpperCase() || null;
    const name = (cols[4] ?? '').trim();
    if (!iso2 || iso2.length !== 2 || !name) continue;

    const aliases = Array.from(
      new Set([
        iso2.toLowerCase(),
        ...(iso3 ? [iso3.toLowerCase()] : []),
        ...(COUNTRY_ALIASES[iso2] ?? []),
      ]),
    );

    rows.push({
      iso2,
      iso3,
      name,
      normalizedName: normalizeLocationToken(name),
      aliases: JSON.stringify(aliases),
      searchTerms: buildSearchTerms([name, iso2, iso3, ...aliases]),
      hasPublicSponsorRegister: PUBLIC_SPONSOR_REGISTER_COUNTRIES.has(iso2),
    });
  }
  return rows;
}

export function parseAdmin1Tsv(raw: string, validCountryIso2: Set<string>): ParsedStateRow[] {
  const rows: ParsedStateRow[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const cols = line.split('\t');
    const fullCode = (cols[0] ?? '').trim();
    const name = (cols[1] ?? '').trim();
    const asciiName = (cols[2] ?? '').trim();
    const dotIdx = fullCode.indexOf('.');
    if (dotIdx <= 0 || !name) continue;

    const countryIso2 = fullCode.slice(0, dotIdx).toUpperCase();
    const code = fullCode.slice(dotIdx + 1);
    if (!validCountryIso2.has(countryIso2) || !code) continue;

    rows.push({
      id: `${countryIso2}.${code}`,
      countryIso2,
      code,
      name,
      normalizedName: normalizeLocationToken(name),
      searchTerms: buildSearchTerms([name, asciiName, code]),
    });
  }
  return rows;
}

export function parseCities15000Tsv(
  raw: string,
  validCountryIso2: Set<string>,
  validStateIds: Set<string>,
): ParsedCityRow[] {
  const rows: ParsedCityRow[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const cols = line.split('\t');
    const id = (cols[0] ?? '').trim();
    const name = (cols[1] ?? '').trim();
    const asciiName = (cols[2] ?? '').trim();
    const altRaw = (cols[3] ?? '').trim();
    const countryIso2 = (cols[8] ?? '').trim().toUpperCase();
    const admin1Code = (cols[10] ?? '').trim();
    const population = Number.parseInt(cols[14] ?? '0', 10) || 0;

    if (!id || !name || !validCountryIso2.has(countryIso2)) continue;

    const normalizedName = normalizeLocationToken(name);
    const candidateStateId = admin1Code ? `${countryIso2}.${admin1Code}` : null;
    const stateId =
      candidateStateId && validStateIds.has(candidateStateId) ? candidateStateId : null;

    // Keep concise Latin/ASCII aliases + curated aliases to stay fast and lean in PostgreSQL
    const latinAliases = altRaw
      .split(',')
      .map((a) => a.trim())
      .filter((a) => a.length >= 2 && a.length <= 60 && /^[\x20-\x7E\u00C0-\u024F]+$/.test(a))
      .slice(0, 15);

    const curated = CITY_ALIASES[normalizedName] ?? [];
    const uniqueAliases = Array.from(
      new Set([
        ...curated,
        ...(asciiName && asciiName !== name ? [asciiName] : []),
        ...latinAliases,
      ]),
    ).slice(0, 20);

    rows.push({
      id,
      countryIso2,
      stateId,
      name,
      normalizedName,
      population,
      aliases: JSON.stringify(uniqueAliases),
      searchTerms: buildSearchTerms([name, asciiName, ...uniqueAliases]),
    });
  }
  return rows;
}

@Injectable()
export class LocationsSeederService implements OnModuleInit {
  private readonly logger = new Logger(LocationsSeederService.name);
  private seedingPromise: Promise<LocationSeedSummary> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly httpClient: HttpClientService,
    @Optional() private readonly configService?: ConfigService<AppConfig, true>,
  ) {}

  onModuleInit(): void {
    const isTest = this.configService?.get('NODE_ENV', { infer: true }) === 'test';
    const rawAutoSeed = this.configService?.get('LOCATIONS_AUTO_SEED', { infer: true });
    const autoSeed = rawAutoSeed === undefined ? true : Boolean(rawAutoSeed);

    if (isTest || !autoSeed) {
      return;
    }

    this.seedIfEmpty().catch((err) => {
      this.logger.warn(`Automatic location directory seed skipped/failed: ${err.message}`);
    });
  }

  async seedIfEmpty(): Promise<LocationSeedSummary> {
    const count = await this.prisma.locationCountry.count();
    if (count > 0) {
      return { countries: count, states: 0, cities: 0, skipped: true };
    }
    return this.seedFromGeonames({ force: false });
  }

  async seedFromGeonames(options: { force?: boolean } = {}): Promise<LocationSeedSummary> {
    if (this.seedingPromise) {
      return this.seedingPromise;
    }

    this.seedingPromise = this.runSeed(options).finally(() => {
      this.seedingPromise = null;
    });
    return this.seedingPromise;
  }

  private async runSeed(options: { force?: boolean }): Promise<LocationSeedSummary> {
    const existingCount = await this.prisma.locationCountry.count();
    if (existingCount > 0 && !options.force) {
      return { countries: existingCount, states: 0, cities: 0, skipped: true };
    }

    this.logger.log('Downloading GeoNames countryInfo, admin1CodesASCII, and cities15000...');

    const [countriesRes, admin1Res, citiesZipRes] = await Promise.all([
      this.httpClient.get<string>(GEONAMES_COUNTRIES_URL, {
        serviceName: 'GeoNames-Countries',
        responseType: 'text',
        timeoutMs: 30_000,
        maxRetries: 2,
      }),
      this.httpClient.get<string>(GEONAMES_ADMIN1_URL, {
        serviceName: 'GeoNames-Admin1',
        responseType: 'text',
        timeoutMs: 30_000,
        maxRetries: 2,
      }),
      this.httpClient.get<Buffer>(GEONAMES_CITIES15000_URL, {
        serviceName: 'GeoNames-Cities15000',
        responseType: 'buffer',
        timeoutMs: 45_000,
        maxRetries: 2,
      }),
    ]);

    const countries = parseCountryInfoTsv(countriesRes.data);
    const validCountries = new Set(countries.map((c) => c.iso2));
    const states = parseAdmin1Tsv(admin1Res.data, validCountries);
    const validStates = new Set(states.map((s) => s.id));
    const citiesTxt = extractZipTextEntry(citiesZipRes.data, '.txt');
    const cities = parseCities15000Tsv(citiesTxt, validCountries, validStates);

    this.logger.log(
      `Parsed GeoNames catalog: ${countries.length} countries, ${states.length} states, ${cities.length} cities`,
    );

    if (options.force) {
      await this.prisma.locationCity.deleteMany();
      await this.prisma.locationState.deleteMany();
      await this.prisma.locationCountry.deleteMany();
    }

    await this.insertInChunks(countries, (chunk) =>
      this.prisma.locationCountry.createMany({ data: chunk, skipDuplicates: true }),
    );
    await this.insertInChunks(states, (chunk) =>
      this.prisma.locationState.createMany({ data: chunk, skipDuplicates: true }),
    );
    await this.insertInChunks(cities, (chunk) =>
      this.prisma.locationCity.createMany({ data: chunk, skipDuplicates: true }),
    );

    this.logger.log('GeoNames location directory seeded successfully.');
    return {
      countries: countries.length,
      states: states.length,
      cities: cities.length,
      skipped: false,
    };
  }

  private async insertInChunks<T>(
    items: T[],
    writer: (chunk: T[]) => Promise<unknown>,
    chunkSize = 1000,
  ): Promise<void> {
    for (let i = 0; i < items.length; i += chunkSize) {
      await writer(items.slice(i, i + chunkSize));
    }
  }
}
