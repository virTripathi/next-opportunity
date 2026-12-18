import { Injectable } from '@nestjs/common';
import { COUNTRY_ALIASES, US_STATE_ABBREVIATIONS } from './locations.constants';
import { normalizeLocationToken } from './location-normalizer.util';
import { CountryAliasRecord, LocationsRepository, StateLookupRecord } from './locations.repository';

export interface ResolvedJobLocation {
  rawLocation: string | null;
  countryIso2: string | null;
  countryName: string | null;
  stateName: string | null;
  cityName: string | null;
  isRemote: boolean;
  isGlobalRemote: boolean;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const UNAMBIGUOUS_TWO_LETTER_COUNTRIES = new Set([
  'uk',
  'gb',
  'nl',
  'au',
  'nz',
  'ie',
  'sg',
  'ch',
  'se',
  'dk',
  'no',
  'fr',
  'es',
  'pl',
  'jp',
  'ae',
]);

@Injectable()
export class JobLocationResolverService {
  private countryCache: { expiresAt: number; data: CountryAliasRecord[] } | null = null;
  private stateCache: { expiresAt: number; data: StateLookupRecord[] } | null = null;

  constructor(private readonly locationsRepo: LocationsRepository) {}

  async resolve(
    rawLocation?: string | null,
    workMode?: string | null,
  ): Promise<ResolvedJobLocation> {
    const trimmed = rawLocation?.trim() || null;
    const lowerRaw = trimmed?.toLowerCase() ?? '';
    const isRemote = workMode === 'remote' || /\bremote\b/i.test(lowerRaw);

    if (!trimmed) {
      return {
        rawLocation: null,
        countryIso2: null,
        countryName: null,
        stateName: null,
        cityName: null,
        isRemote,
        isGlobalRemote: isRemote,
      };
    }

    const strippedRemote = trimmed
      .replace(/^\s*remote\s*[-–—:|(/]?\s*/i, '')
      .replace(/\s*\(\s*remote\s*\)\s*$/i, '')
      .replace(/[()]/g, ' ')
      .trim();

    const normalizedWhole = normalizeLocationToken(strippedRemote);
    if (
      !normalizedWhole ||
      ['remote', 'anywhere', 'worldwide', 'global', 'work from anywhere'].includes(normalizedWhole)
    ) {
      return {
        rawLocation: trimmed,
        countryIso2: null,
        countryName: null,
        stateName: null,
        cityName: null,
        isRemote: true,
        isGlobalRemote: true,
      };
    }

    const [countries, states] = await Promise.all([this.getCountries(), this.getStates()]);
    const countryByIso = new Map(countries.map((c) => [c.iso2, c]));

    const segments = strippedRemote
      .split(/[,/|•·]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    let resolvedCountry: CountryAliasRecord | null = null;
    let resolvedState: StateLookupRecord | null = null;
    let resolvedCityName: string | null = null;

    // 1. Resolve explicit full country names or unambiguous 2-letter codes from right-to-left
    for (let i = segments.length - 1; i >= 0; i--) {
      const segNorm = normalizeLocationToken(segments[i]);
      if (!segNorm) continue;

      const isExplicitCountryToken =
        segNorm.length >= 3 || UNAMBIGUOUS_TWO_LETTER_COUNTRIES.has(segNorm);
      if (isExplicitCountryToken) {
        const matchedCountry = this.matchCountryToken(segNorm, countries);
        if (matchedCountry) {
          resolvedCountry = matchedCountry;
          continue;
        }
      }

      const matchedState = states.find(
        (s) =>
          s.normalizedName === segNorm &&
          (!resolvedCountry || s.countryIso2 === resolvedCountry.iso2),
      );
      if (matchedState) {
        resolvedState = matchedState;
        if (!resolvedCountry) {
          resolvedCountry = countryByIso.get(matchedState.countryIso2) ?? null;
        }
      }
    }

    // 2. Check ambiguous 2-letter trailing segments (e.g. "CA", "IN", "DE") using city disambiguation
    const firstToken = normalizeLocationToken(segments[0] ?? strippedRemote);
    const trailingTwoLetter =
      segments.length >= 2 ? segments[segments.length - 1].trim().toUpperCase() : null;

    if (
      !resolvedCountry &&
      trailingTwoLetter &&
      trailingTwoLetter.length === 2 &&
      !UNAMBIGUOUS_TWO_LETTER_COUNTRIES.has(trailingTwoLetter.toLowerCase())
    ) {
      const usStateFull = US_STATE_ABBREVIATIONS[trailingTwoLetter];
      const countryCandidate = this.matchCountryToken(trailingTwoLetter.toLowerCase(), countries);
      const cityCandidates = firstToken
        ? await this.locationsRepo.findCitiesByNormalizedName(firstToken)
        : [];

      const cityInCountry = countryCandidate
        ? cityCandidates.find((c) => c.countryIso2 === countryCandidate.iso2)
        : undefined;
      const cityInUsState = usStateFull
        ? cityCandidates.find(
            (c) =>
              c.countryIso2 === 'US' &&
              (!c.stateName ||
                normalizeLocationToken(c.stateName) === normalizeLocationToken(usStateFull)),
          )
        : undefined;

      if (cityInUsState && !cityInCountry) {
        resolvedCountry = countryByIso.get('US') ?? null;
        resolvedState =
          states.find(
            (s) =>
              s.countryIso2 === 'US' && s.normalizedName === normalizeLocationToken(usStateFull),
          ) ?? null;
        resolvedCityName = cityInUsState.cityName ?? null;
      } else if (cityInCountry) {
        resolvedCountry = countryCandidate;
        resolvedCityName = cityInCountry.cityName ?? null;
      } else if (usStateFull) {
        resolvedCountry = countryByIso.get('US') ?? null;
        resolvedState =
          states.find(
            (s) =>
              s.countryIso2 === 'US' && s.normalizedName === normalizeLocationToken(usStateFull),
          ) ?? null;
      } else if (countryCandidate) {
        resolvedCountry = countryCandidate;
      }
    }

    // 3. Resolve city on leftmost segment if not already resolved
    if (
      !resolvedCityName &&
      firstToken &&
      (!resolvedCountry || firstToken !== resolvedCountry.normalizedName)
    ) {
      const cityMatches = await this.locationsRepo.findCitiesByNormalizedName(
        firstToken,
        resolvedCountry?.iso2,
      );
      if (cityMatches.length > 0) {
        const topCity = cityMatches[0];
        resolvedCityName = topCity.cityName ?? null;
        if (!resolvedCountry) {
          resolvedCountry = countryByIso.get(topCity.countryIso2) ?? null;
        }
        if (!resolvedState && topCity.stateName) {
          resolvedState =
            states.find(
              (s) =>
                s.countryIso2 === topCity.countryIso2 &&
                s.normalizedName === normalizeLocationToken(topCity.stateName!),
            ) ?? null;
        }
      }
    }

    // 4. Final fallback on whole string
    if (!resolvedCountry) {
      resolvedCountry = this.matchCountryToken(normalizedWhole, countries);
    }

    const isGlobalRemote = isRemote && !resolvedCountry && !resolvedState && !resolvedCityName;

    return {
      rawLocation: trimmed,
      countryIso2: resolvedCountry?.iso2 ?? null,
      countryName: resolvedCountry?.name ?? null,
      stateName: resolvedState?.name ?? null,
      cityName: resolvedCityName,
      isRemote,
      isGlobalRemote,
    };
  }

  private matchCountryToken(
    normalizedToken: string,
    countries: CountryAliasRecord[],
  ): CountryAliasRecord | null {
    for (const c of countries) {
      if (
        c.normalizedName === normalizedToken ||
        c.iso2.toLowerCase() === normalizedToken ||
        c.aliases.some((a) => normalizeLocationToken(a) === normalizedToken)
      ) {
        return c;
      }
    }

    for (const [iso2, aliases] of Object.entries(COUNTRY_ALIASES)) {
      if (aliases.some((a) => normalizeLocationToken(a) === normalizedToken)) {
        return (
          countries.find((c) => c.iso2 === iso2) ?? {
            iso2,
            name: aliases[aliases.length - 1] ?? iso2,
            normalizedName: normalizeLocationToken(aliases[aliases.length - 1] ?? iso2),
            aliases,
            hasPublicSponsorRegister: false,
          }
        );
      }
    }

    return null;
  }

  private async getCountries(): Promise<CountryAliasRecord[]> {
    const now = Date.now();
    if (this.countryCache && this.countryCache.expiresAt > now) {
      return this.countryCache.data;
    }
    const data = await this.locationsRepo.listCountriesWithAliases();
    this.countryCache = { data, expiresAt: now + CACHE_TTL_MS };
    return data;
  }

  private async getStates(): Promise<StateLookupRecord[]> {
    const now = Date.now();
    if (this.stateCache && this.stateCache.expiresAt > now) {
      return this.stateCache.data;
    }
    const data = await this.locationsRepo.listStatesForLookup();
    this.stateCache = { data, expiresAt: now + CACHE_TTL_MS };
    return data;
  }
}
