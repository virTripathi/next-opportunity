import { Injectable } from '@nestjs/common';
import type {
  JobFeasibilityAssessment,
  LocationAssessment,
  LocationOption,
  NormalizedJob,
  SearchPreferences,
  SponsorshipAssessment,
} from '@runglane/shared-types';
import {
  JobLocationResolverService,
  ResolvedJobLocation,
} from '../../locations/job-location-resolver.service';
import { CITY_ALIASES } from '../../locations/locations.constants';
import { normalizeLocationToken } from '../../locations/location-normalizer.util';
import { SponsorLookupService } from '../../sponsors/sponsor-lookup.service';
import type { CandidateRankingContext } from '../contracts/ranking-provider';

const PENALTY_LOCATION_MISMATCH = 0.12;
const PENALTY_LOCATION_UNSPECIFIED = 0.03;
const PENALTY_SPONSOR_UNCONFIRMED = 0.08;
const PENALTY_SPONSOR_NO_REGISTER = 0.04;
const PENALTY_SPONSOR_REJECTED_OR_SANCTIONED = 0.2;

@Injectable()
export class FeasibilityScorerService {
  constructor(
    private readonly locationResolver: JobLocationResolverService,
    private readonly sponsorLookup: SponsorLookupService,
  ) {}

  async evaluate(
    job: NormalizedJob,
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): Promise<JobFeasibilityAssessment> {
    const authorizedCountries = this.resolveAuthorizedCountries(preferences, candidateContext);
    const preferredLocations = this.resolvePreferredLocations(preferences, candidateContext);
    const legacyLocations = this.resolveLegacyLocationStrings(preferences, candidateContext);
    const acceptsRemote = this.acceptsRemoteWorkMode(preferences, candidateContext);

    const resolvedJobLoc = await this.locationResolver.resolve(job.location, job.workMode);
    const locationAssessment = this.assessLocation(
      resolvedJobLoc,
      preferredLocations,
      legacyLocations,
      acceptsRemote,
    );

    const sponsorshipAssessment = await this.sponsorLookup.assessSponsorship({
      company: job.company,
      jobCountryIso2: resolvedJobLoc.countryIso2,
      jobCountryName: resolvedJobLoc.countryName,
      isGlobalRemote: resolvedJobLoc.isGlobalRemote,
      description: job.description,
      authorizedCountries,
      needsVisaSponsorship: candidateContext?.needsVisaSponsorship,
    });

    const locationPenalty = this.computeLocationPenalty(
      locationAssessment,
      preferredLocations.length > 0 || legacyLocations.length > 0,
    );
    const sponsorshipPenalty = this.computeSponsorshipPenalty(sponsorshipAssessment);

    return {
      sponsorship: sponsorshipAssessment,
      location: locationAssessment,
      locationPenalty,
      sponsorshipPenalty,
    };
  }

  private resolveAuthorizedCountries(
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): string[] {
    const raw =
      (candidateContext?.authorizedCountries?.length ?? 0) > 0
        ? candidateContext!.authorizedCountries!
        : (preferences.authorizedCountries ?? []);
    return Array.from(new Set(raw.map((c) => c.trim().toUpperCase()).filter(Boolean)));
  }

  private resolvePreferredLocations(
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): LocationOption[] {
    if ((candidateContext?.preferredLocations?.length ?? 0) > 0) {
      return candidateContext!.preferredLocations!;
    }
    return preferences.preferredLocations ?? [];
  }

  private resolveLegacyLocationStrings(
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): string[] {
    const raw =
      (preferences.locations?.length ?? 0) > 0
        ? preferences.locations
        : (candidateContext?.targetLocations ?? []);
    return raw.map((l) => l.trim()).filter(Boolean);
  }

  private acceptsRemoteWorkMode(
    preferences: SearchPreferences<Date>,
    candidateContext?: CandidateRankingContext,
  ): boolean {
    const modes =
      (preferences.workModes?.length ?? 0) > 0
        ? preferences.workModes
        : (candidateContext?.targetWorkModes ?? []);
    return modes.length === 0 || modes.includes('any') || modes.includes('remote');
  }

  private assessLocation(
    resolved: ResolvedJobLocation,
    preferredLocations: LocationOption[],
    legacyLocations: string[],
    acceptsRemote: boolean,
  ): LocationAssessment {
    const resolvedLabel =
      [resolved.cityName, resolved.stateName, resolved.countryName].filter(Boolean).join(', ') ||
      resolved.rawLocation;

    if (preferredLocations.length === 0 && legacyLocations.length === 0) {
      return {
        status: resolved.isGlobalRemote
          ? 'remote_compatible'
          : resolvedLabel
            ? 'matched'
            : 'unspecified',
        resolvedCountryIso2: resolved.countryIso2,
        resolvedLabel,
        detail: resolvedLabel
          ? `Job location: ${resolvedLabel} (no location filter configured).`
          : 'Job location unspecified (no location filter configured).',
      };
    }

    if (resolved.isGlobalRemote && acceptsRemote) {
      return {
        status: 'remote_compatible',
        resolvedCountryIso2: null,
        resolvedLabel: resolved.rawLocation ?? 'Remote',
        detail: 'Global remote role compatible with remote preference.',
      };
    }

    // Match structured preferred locations
    for (const pref of preferredLocations) {
      if (this.matchesStructuredPreference(resolved, pref, acceptsRemote)) {
        return {
          status: 'matched',
          resolvedCountryIso2: resolved.countryIso2,
          resolvedLabel: resolvedLabel ?? pref.label,
          detail: `Matches preferred location "${pref.label}".`,
        };
      }
    }

    // Fallback: match legacy free-text locations if structured list wasn't set
    if (preferredLocations.length === 0 && legacyLocations.length > 0) {
      const rawNorm = normalizeLocationToken(resolved.rawLocation ?? '');
      const cityNorm = normalizeLocationToken(resolved.cityName ?? '');
      const countryNorm = normalizeLocationToken(resolved.countryName ?? '');
      const legacyMatched = legacyLocations.some((loc) => {
        const normLoc = normalizeLocationToken(loc);
        if (!normLoc) return false;
        if (normLoc === 'remote' && resolved.isRemote && acceptsRemote) return true;
        return (
          rawNorm.includes(normLoc) ||
          (cityNorm && (cityNorm === normLoc || normLoc.includes(cityNorm))) ||
          (countryNorm && countryNorm === normLoc)
        );
      });
      if (legacyMatched) {
        return {
          status: 'matched',
          resolvedCountryIso2: resolved.countryIso2,
          resolvedLabel,
          detail: `Matches preferred location (${resolvedLabel ?? resolved.rawLocation}).`,
        };
      }
    }

    if (!resolved.rawLocation && !resolved.countryIso2 && !resolved.isRemote) {
      return {
        status: 'unspecified',
        resolvedCountryIso2: null,
        resolvedLabel: null,
        detail: 'Job location was not specified in the posting.',
      };
    }

    return {
      status: 'mismatch',
      resolvedCountryIso2: resolved.countryIso2,
      resolvedLabel,
      detail: `Location "${resolvedLabel ?? resolved.rawLocation}" is outside your preferred locations.`,
    };
  }

  private matchesStructuredPreference(
    resolved: ResolvedJobLocation,
    pref: LocationOption,
    acceptsRemote: boolean,
  ): boolean {
    if (resolved.countryIso2 && resolved.countryIso2 !== pref.countryIso2) {
      return false;
    }

    if (pref.type === 'country') {
      return resolved.countryIso2 === pref.countryIso2;
    }

    if (pref.type === 'state') {
      if (resolved.isRemote && acceptsRemote && resolved.countryIso2 === pref.countryIso2) {
        return true;
      }
      const prefState = normalizeLocationToken(pref.stateName ?? '');
      const jobState = normalizeLocationToken(resolved.stateName ?? '');
      return Boolean(prefState && jobState && prefState === jobState);
    }

    // City preference
    if (resolved.isRemote && acceptsRemote && resolved.countryIso2 === pref.countryIso2) {
      return true;
    }
    const prefCity = normalizeLocationToken(pref.cityName ?? '');
    const jobCity = normalizeLocationToken(resolved.cityName ?? '');
    if (prefCity && jobCity && prefCity === jobCity) {
      return true;
    }
    if (prefCity) {
      const rawNorm = normalizeLocationToken(resolved.rawLocation ?? '');
      const aliases = CITY_ALIASES[prefCity] ?? [];
      return rawNorm.includes(prefCity) || aliases.some((a) => rawNorm.includes(a));
    }
    return false;
  }

  private computeLocationPenalty(
    assessment: LocationAssessment,
    hasLocationPreferences: boolean,
  ): number {
    if (!hasLocationPreferences) return 0;
    if (assessment.status === 'mismatch') return PENALTY_LOCATION_MISMATCH;
    if (assessment.status === 'unspecified') return PENALTY_LOCATION_UNSPECIFIED;
    return 0;
  }

  private computeSponsorshipPenalty(assessment: SponsorshipAssessment): number {
    if (assessment.status === 'sanctioned') {
      return PENALTY_SPONSOR_REJECTED_OR_SANCTIONED;
    }
    if (!assessment.requiresSponsorshipForUser) {
      return 0;
    }
    switch (assessment.status) {
      case 'explicit_no_sponsorship':
        return PENALTY_SPONSOR_REJECTED_OR_SANCTIONED;
      case 'unconfirmed':
        return assessment.registerCoverage === 'unknown' ? 0 : PENALTY_SPONSOR_UNCONFIRMED;
      case 'no_public_register':
        return PENALTY_SPONSOR_NO_REGISTER;
      case 'not_required':
      case 'verified_active':
      case 'verified_historical':
      case 'jd_confirmed':
      default:
        return 0;
    }
  }
}
