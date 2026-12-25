import type {
  CountryOption,
  LocationOption,
  NormalizedJob,
  SearchPreferences,
} from '@runglane/shared-types';
import { JobLocationResolverService } from '../../locations/job-location-resolver.service';
import {
  CountryAliasRecord,
  LocationsRepository,
  StateLookupRecord,
} from '../../locations/locations.repository';
import { SponsorLookupService } from '../../sponsors/sponsor-lookup.service';
import { SponsorEntityRecord, SponsorsRepository } from '../../sponsors/sponsors.repository';
import { DeterministicScorerService } from './deterministic-scorer.service';
import { FeasibilityScorerService } from './feasibility-scorer.service';

class StubLocationsRepo extends LocationsRepository {
  private readonly countries: CountryAliasRecord[] = [
    {
      iso2: 'IN',
      name: 'India',
      normalizedName: 'india',
      aliases: ['in', 'india'],
      hasPublicSponsorRegister: false,
    },
    {
      iso2: 'GB',
      name: 'United Kingdom',
      normalizedName: 'united kingdom',
      aliases: ['gb', 'uk', 'united kingdom'],
      hasPublicSponsorRegister: true,
    },
    {
      iso2: 'NL',
      name: 'Netherlands',
      normalizedName: 'netherlands',
      aliases: ['nl', 'netherlands'],
      hasPublicSponsorRegister: true,
    },
    {
      iso2: 'DE',
      name: 'Germany',
      normalizedName: 'germany',
      aliases: ['de', 'germany'],
      hasPublicSponsorRegister: false,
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
  ];
  private readonly cities: Array<LocationOption & { normalized: string }> = [
    {
      id: 'city:1277333',
      type: 'city',
      label: 'Bengaluru, Karnataka, India',
      countryIso2: 'IN',
      countryName: 'India',
      stateName: 'Karnataka',
      cityName: 'Bengaluru',
      normalized: 'bengaluru',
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
  async searchLocations(): Promise<LocationOption[]> {
    return [];
  }
  async findCitiesByNormalizedName(
    normalizedToken: string,
    countryIso2?: string,
  ): Promise<LocationOption[]> {
    return this.cities.filter(
      (c) =>
        (!countryIso2 || c.countryIso2 === countryIso2) &&
        (c.normalized === normalizedToken ||
          (normalizedToken === 'bangalore' && c.normalized === 'bengaluru')),
    );
  }
}

class StubSponsorsRepo extends SponsorsRepository {
  entities: SponsorEntityRecord[] = [
    {
      id: '1',
      countryIso2: 'GB',
      sourceId: 'uk_home_office',
      legalName: 'Monzo Bank Limited',
      normalizedName: 'monzo bank',
      registryIdentifier: 'london',
      status: 'active',
      routes: ['Skilled Worker'],
      city: 'London',
    },
  ];

  async replaceSourceSponsors(): Promise<number> {
    return 0;
  }
  async findExactMatches(countryIso2: string, normalizedName: string) {
    return this.entities.filter(
      (e) => e.countryIso2 === countryIso2 && e.normalizedName === normalizedName,
    );
  }
  async findPrefixMatches(countryIso2: string, prefixToken: string) {
    return this.entities.filter(
      (e) => e.countryIso2 === countryIso2 && e.normalizedName.startsWith(prefixToken),
    );
  }
  async countCountryEntities(countryIso2: string) {
    return this.entities.filter((e) => e.countryIso2 === countryIso2).length;
  }
  async startSyncRun(): Promise<string> {
    return 'run-1';
  }
  async finishSyncRun(): Promise<void> {}
}

describe('FeasibilityScorerService & Penalty-Only Scoring', () => {
  const resolver = new JobLocationResolverService(new StubLocationsRepo());
  const lookup = new SponsorLookupService(new StubSponsorsRepo());
  const feasibilityScorer = new FeasibilityScorerService(resolver, lookup);
  const detScorer = new DeterministicScorerService();

  const baseJob: NormalizedJob = {
    sourceId: 'fixture',
    sourceJobId: '1',
    canonicalUrl: 'https://example.com/job/1',
    company: 'Monzo Bank',
    title: 'Senior Backend Engineer',
    description: 'TypeScript and PostgreSQL role.',
    location: 'London, UK',
    workMode: 'hybrid',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date(),
  };

  const basePrefs: SearchPreferences<Date> = {
    id: 'pref-1',
    name: 'default',
    targetTitles: ['Senior Backend Engineer'],
    skills: ['TypeScript', 'PostgreSQL'],
    locations: ['Bengaluru, Karnataka, India', 'United Kingdom'],
    preferredLocations: [
      {
        id: 'city:1277333',
        type: 'city',
        label: 'Bengaluru, Karnataka, India',
        countryIso2: 'IN',
        countryName: 'India',
        stateName: 'Karnataka',
        cityName: 'Bengaluru',
      },
      {
        id: 'country:GB',
        type: 'country',
        label: 'United Kingdom',
        countryIso2: 'GB',
        countryName: 'United Kingdom',
      },
    ],
    authorizedCountries: ['IN'],
    workModes: ['remote', 'hybrid'],
    seniority: ['senior'],
    excludedCompanies: [],
    excludedKeywords: [],
    rankingWeights: {
      experience: 0.4,
      skills: 0.3,
      title: 0.15,
      workMode: 0.1,
      compensation: 0.05,
    },
  };

  it('applies zero penalty when foreign role matches preferred location and verified sponsor', async () => {
    const feasibility = await feasibilityScorer.evaluate(baseJob, basePrefs, {
      authorizedCountries: ['IN'],
      preferredLocations: basePrefs.preferredLocations,
    });
    expect(feasibility.location.status).toBe('matched');
    expect(feasibility.sponsorship.status).toBe('verified_active');
    expect(feasibility.locationPenalty).toBe(0);
    expect(feasibility.sponsorshipPenalty).toBe(0);

    const scoreWithout = detScorer.evaluate(baseJob, basePrefs).finalScore;
    const scoreWith = detScorer.evaluate(baseJob, basePrefs, { feasibility }).finalScore;
    expect(scoreWith).toBe(scoreWithout); // Never inflates score
  });

  it('applies zero sponsorship penalty for domestic jobs in authorized country', async () => {
    const blrJob: NormalizedJob = {
      ...baseJob,
      company: 'Local Indian Startup',
      location: 'Bangalore, India',
    };
    const feasibility = await feasibilityScorer.evaluate(blrJob, basePrefs, {
      authorizedCountries: ['IN'],
      preferredLocations: basePrefs.preferredLocations,
    });
    expect(feasibility.location.status).toBe('matched');
    expect(feasibility.sponsorship.status).toBe('not_required');
    expect(feasibility.locationPenalty).toBe(0);
    expect(feasibility.sponsorshipPenalty).toBe(0);
  });

  it('deducts points when foreign job is unconfirmed in register and outside preferred locations', async () => {
    const unconfirmedUkOutsidePrefs: NormalizedJob = {
      ...baseJob,
      company: 'Unlisted UK Agency',
      location: 'London, UK',
    };
    const indiaOnlyPrefs: SearchPreferences<Date> = {
      ...basePrefs,
      locations: ['Bengaluru, Karnataka, India'],
      preferredLocations: [basePrefs.preferredLocations![0]],
    };

    const feasibility = await feasibilityScorer.evaluate(
      unconfirmedUkOutsidePrefs,
      indiaOnlyPrefs,
      {
        authorizedCountries: ['IN'],
        preferredLocations: indiaOnlyPrefs.preferredLocations,
      },
    );
    expect(feasibility.location.status).toBe('mismatch');
    expect(feasibility.sponsorship.status).toBe('unconfirmed');
    expect(feasibility.locationPenalty).toBe(0.12);
    expect(feasibility.sponsorshipPenalty).toBe(0.08);

    const baseScore = detScorer.evaluate(unconfirmedUkOutsidePrefs, indiaOnlyPrefs).finalScore;
    const penalized = detScorer.evaluate(unconfirmedUkOutsidePrefs, indiaOnlyPrefs, {
      feasibility,
    });
    expect(penalized.finalScore).toBeCloseTo(baseScore - 0.2, 3);
    expect(penalized.breakdown.locationPenalty).toBe(0.12);
    expect(penalized.breakdown.sponsorshipPenalty).toBe(0.08);
  });

  it('applies smaller deduction for foreign country with no public sponsor register', async () => {
    const berlinJob: NormalizedJob = {
      ...baseJob,
      company: 'German SaaS GmbH',
      location: 'Berlin, Germany',
    };
    const feasibility = await feasibilityScorer.evaluate(berlinJob, basePrefs, {
      authorizedCountries: ['IN'],
      preferredLocations: [
        {
          id: 'country:DE',
          type: 'country',
          label: 'Germany',
          countryIso2: 'DE',
          countryName: 'Germany',
        },
      ],
    });
    expect(feasibility.location.status).toBe('matched');
    expect(feasibility.sponsorship.status).toBe('no_public_register');
    expect(feasibility.locationPenalty).toBe(0);
    expect(feasibility.sponsorshipPenalty).toBe(0.04);
  });
});
