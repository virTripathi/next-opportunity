import { Injectable } from '@nestjs/common';
import type { CountryOption, LocationOption } from '@runglane/shared-types';
import { PrismaService } from '../storage/prisma.service';
import { formatLocationLabel, normalizeLocationToken } from './location-normalizer.util';
import { CountryAliasRecord, LocationsRepository, StateLookupRecord } from './locations.repository';

@Injectable()
export class PrismaLocationsRepository implements LocationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async countCountries(): Promise<number> {
    return this.prisma.locationCountry.count();
  }

  async listCountries(): Promise<CountryOption[]> {
    const rows = await this.prisma.locationCountry.findMany({
      orderBy: { name: 'asc' },
      select: {
        iso2: true,
        name: true,
        hasPublicSponsorRegister: true,
      },
    });
    return rows;
  }

  async listCountriesWithAliases(): Promise<CountryAliasRecord[]> {
    const rows = await this.prisma.locationCountry.findMany({
      orderBy: { name: 'asc' },
      select: {
        iso2: true,
        name: true,
        normalizedName: true,
        aliases: true,
        hasPublicSponsorRegister: true,
      },
    });

    return rows.map((row) => ({
      iso2: row.iso2,
      name: row.name,
      normalizedName: row.normalizedName,
      aliases: this.safeParseArray(row.aliases),
      hasPublicSponsorRegister: row.hasPublicSponsorRegister,
    }));
  }

  async listStatesForLookup(): Promise<StateLookupRecord[]> {
    const rows = await this.prisma.locationState.findMany({
      select: {
        id: true,
        countryIso2: true,
        code: true,
        name: true,
        normalizedName: true,
        country: { select: { name: true } },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      countryIso2: row.countryIso2,
      countryName: row.country.name,
      code: row.code,
      name: row.name,
      normalizedName: row.normalizedName,
    }));
  }

  async searchLocations(query: string, limit = 15): Promise<LocationOption[]> {
    const normalized = normalizeLocationToken(query);
    if (!normalized) {
      return [];
    }

    const cappedLimit = Math.min(Math.max(limit, 1), 50);

    const [countries, states, cities] = await Promise.all([
      this.prisma.locationCountry.findMany({
        where: {
          OR: [
            { normalizedName: { contains: normalized } },
            { searchTerms: { contains: normalized } },
          ],
        },
        take: cappedLimit,
        orderBy: { name: 'asc' },
      }),
      this.prisma.locationState.findMany({
        where: {
          OR: [
            { normalizedName: { contains: normalized } },
            { searchTerms: { contains: normalized } },
          ],
        },
        include: { country: { select: { name: true } } },
        take: cappedLimit,
        orderBy: { name: 'asc' },
      }),
      this.prisma.locationCity.findMany({
        where: {
          OR: [
            { normalizedName: { startsWith: normalized } },
            { searchTerms: { contains: normalized } },
          ],
        },
        include: {
          country: { select: { name: true } },
          state: { select: { name: true } },
        },
        take: cappedLimit * 3,
        orderBy: { population: 'desc' },
      }),
    ]);

    const scored: Array<{ rank: number; pop: number; option: LocationOption }> = [];

    for (const country of countries) {
      const aliases = this.safeParseArray(country.aliases).map(normalizeLocationToken);
      const isExact =
        country.normalizedName === normalized ||
        country.iso2.toLowerCase() === normalized ||
        aliases.includes(normalized);
      const isPrefix =
        country.normalizedName.startsWith(normalized) ||
        aliases.some((a) => a.startsWith(normalized));

      scored.push({
        rank: isExact ? 0 : isPrefix ? 2 : 5,
        pop: Number.MAX_SAFE_INTEGER,
        option: {
          id: `country:${country.iso2}`,
          type: 'country',
          label: country.name,
          countryIso2: country.iso2,
          countryName: country.name,
          stateName: null,
          cityName: null,
        },
      });
    }

    for (const city of cities) {
      const aliases = this.safeParseArray(city.aliases).map(normalizeLocationToken);
      const isExact = city.normalizedName === normalized || aliases.includes(normalized);
      const isPrefix =
        city.normalizedName.startsWith(normalized) || aliases.some((a) => a.startsWith(normalized));

      scored.push({
        rank: isExact ? 1 : isPrefix ? 3 : 6,
        pop: city.population,
        option: {
          id: `city:${city.id}`,
          type: 'city',
          label: formatLocationLabel(city.name, city.state?.name, city.country.name),
          countryIso2: city.countryIso2,
          countryName: city.country.name,
          stateName: city.state?.name ?? null,
          cityName: city.name,
        },
      });
    }

    for (const state of states) {
      const isExact = state.normalizedName === normalized;
      const isPrefix = state.normalizedName.startsWith(normalized);
      scored.push({
        rank: isExact ? 2 : isPrefix ? 4 : 7,
        pop: 0,
        option: {
          id: `state:${state.id}`,
          type: 'state',
          label: formatLocationLabel(null, state.name, state.country.name),
          countryIso2: state.countryIso2,
          countryName: state.country.name,
          stateName: state.name,
          cityName: null,
        },
      });
    }

    scored.sort(
      (a, b) => a.rank - b.rank || b.pop - a.pop || a.option.label.localeCompare(b.option.label),
    );

    const seenIds = new Set<string>();
    const results: LocationOption[] = [];
    for (const item of scored) {
      if (seenIds.has(item.option.id)) continue;
      seenIds.add(item.option.id);
      results.push(item.option);
      if (results.length >= cappedLimit) break;
    }

    return results;
  }

  async findCitiesByNormalizedName(
    normalizedToken: string,
    countryIso2?: string,
  ): Promise<LocationOption[]> {
    if (!normalizedToken) return [];

    const cities = await this.prisma.locationCity.findMany({
      where: {
        ...(countryIso2 ? { countryIso2: countryIso2.toUpperCase() } : {}),
        OR: [{ normalizedName: normalizedToken }, { searchTerms: { contains: normalizedToken } }],
      },
      include: {
        country: { select: { name: true } },
        state: { select: { name: true } },
      },
      take: 10,
      orderBy: { population: 'desc' },
    });

    return cities
      .filter((city) => {
        if (city.normalizedName === normalizedToken) return true;
        const aliases = this.safeParseArray(city.aliases).map(normalizeLocationToken);
        return aliases.includes(normalizedToken);
      })
      .map((city) => ({
        id: `city:${city.id}`,
        type: 'city' as const,
        label: formatLocationLabel(city.name, city.state?.name, city.country.name),
        countryIso2: city.countryIso2,
        countryName: city.country.name,
        stateName: city.state?.name ?? null,
        cityName: city.name,
      }));
  }

  private safeParseArray(raw: string | null | undefined): string[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }
}
